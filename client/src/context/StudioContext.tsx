import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { deviceVault, DeviceVaultError } from '../lib/device-vault';
import { isProviderId, type ProviderCredentials, type ProviderId } from '../providers/types';

type ToastTone = 'info' | 'success' | 'error';
interface ToastMessage { message: string; tone: ToastTone }
type Revisions = Record<ProviderId, number>;
interface StudioState {
  provider: ProviderId;
  setProvider: (provider: ProviderId) => void;
  vaultState: 'loading' | 'ready' | 'unavailable';
  savedProviders: ProviderId[];
  revisions: Revisions;
  readCredentials: (provider: ProviderId) => Promise<ProviderCredentials | null>;
  saveCredentials: (provider: ProviderId, credentials: ProviderCredentials) => Promise<void>;
  deleteCredentials: (provider: ProviderId) => Promise<void>;
  toast: ToastMessage | null;
  notify: (message: string, tone?: ToastTone) => void;
  dismissToast: () => void;
}

const StudioContext = createContext<StudioState | null>(null);
const CHANGE_CHANNEL = 'vexa-device-connections';

export function StudioProvider({ children }: { children: ReactNode }) {
  const [provider, updateProvider] = useState<ProviderId>('fal');
  const [vaultState, setVaultState] = useState<StudioState['vaultState']>('loading');
  const [savedProviders, setSavedProviders] = useState<ProviderId[]>([]);
  const [revisions, setRevisions] = useState<Revisions>({ fal: 0, replicate: 0, cloudflare: 0 });
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);

  const dismissToast = useCallback(() => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(null);
  }, []);
  const notify = useCallback((message: string, tone: ToastTone = 'info') => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ message, tone });
    toastTimer.current = setTimeout(() => setToast(null), 8000);
  }, []);

  useEffect(() => {
    let active = true;
    void deviceVault.summary().then((summary) => {
      if (!active) return;
      updateProvider(summary.provider);
      setSavedProviders(summary.saved);
      setVaultState('ready');
    }).catch(() => { if (active) setVaultState('unavailable'); });

    try {
      channel.current = new BroadcastChannel(CHANGE_CHANNEL);
      channel.current.onmessage = (event: MessageEvent<unknown>) => {
        const data = event.data;
        if (!data || typeof data !== 'object' || !('provider' in data) || !isProviderId(data.provider)) return;
        const changed = data.provider;
        void deviceVault.summary().then((summary) => {
          if (!active) return;
          setSavedProviders(summary.saved);
          // Reload the affected editor and cancel any test based on deleted/replaced data.
          setRevisions((previous) => ({ ...previous, [changed]: previous[changed] + 1 }));
        }).catch(() => { if (active) setVaultState('unavailable'); });
      };
    } catch { /* Storage still works in browsers without BroadcastChannel. No secret is broadcast. */ }

    return () => {
      active = false;
      channel.current?.close();
      channel.current = null;
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const setProvider = useCallback((next: ProviderId) => {
    updateProvider(next);
    // Provider preference is local too. Switching never deletes another provider's credentials.
    if (vaultState === 'ready') void deviceVault.select(next).catch(() => notify('The provider was selected, but the browser could not remember that preference.', 'error'));
  }, [vaultState, notify]);

  const saveCredentials = useCallback(async (id: ProviderId, credentials: ProviderCredentials) => {
    await deviceVault.save(id, credentials);
    setSavedProviders((previous) => previous.includes(id) ? previous : [...previous, id]);
    setRevisions((previous) => ({ ...previous, [id]: previous[id] + 1 }));
    try { channel.current?.postMessage({ provider: id }); } catch { /* No credentials in messages. */ }
  }, []);

  const deleteCredentials = useCallback(async (id: ProviderId) => {
    try { await deviceVault.remove(id); }
    catch { throw new DeviceVaultError('WRITE_FAILED'); }
    setSavedProviders((previous) => previous.filter((value) => value !== id));
    setRevisions((previous) => ({ ...previous, [id]: previous[id] + 1 }));
    try { channel.current?.postMessage({ provider: id }); } catch { /* No credentials in messages. */ }
  }, []);

  return (
    <StudioContext.Provider value={{ provider, setProvider, vaultState, savedProviders, revisions, readCredentials: deviceVault.read, saveCredentials, deleteCredentials, toast, notify, dismissToast }}>
      {children}
    </StudioContext.Provider>
  );
}

export function useStudio() {
  const context = useContext(StudioContext);
  if (!context) throw new Error('useStudio must be used inside StudioProvider.');
  return context;
}
