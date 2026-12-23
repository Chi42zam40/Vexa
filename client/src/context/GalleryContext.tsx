import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createGalleryPreview } from '../lib/gallery-preview';
import { deviceGallery, galleryError, GalleryStorageError, makeGalleryFile, type GalleryFile, type GalleryItem, type NewGalleryResult } from '../lib/gallery-store';

export type GalleryEntry = GalleryItem & { saveState: 'saved' | 'saving' | 'unsaved'; saveError?: GalleryStorageError };
interface Draft { file: GalleryFile; state: 'saving' | 'unsaved'; error?: GalleryStorageError }
interface GalleryState {
  entries: GalleryEntry[]; loading: boolean; refreshing: boolean; error: GalleryStorageError | null; unreadable: number;
  capture: (input: NewGalleryResult) => string | null; retrySave: (id: string) => Promise<void>;
  read: (id: string, preview?: boolean) => Promise<Blob | null>; remove: (id: string) => Promise<void>; refresh: () => Promise<void>;
}
const GalleryContext = createContext<GalleryState | null>(null);
const CHANNEL = 'vexa-local-gallery';
export function GalleryProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<GalleryItem[]>([]), [drafts, setDrafts] = useState<Map<string, Draft>>(new Map());
  const [loading, setLoading] = useState(true), [refreshing, setRefreshing] = useState(false), [error, setError] = useState<GalleryStorageError | null>(null), [unreadable, setUnreadable] = useState(0);
  const alive = useRef(true), revision = useRef(0), pending = useRef(new Map<string, Draft>()), writing = useRef(new Set<string>());
  const channel = useRef<BroadcastChannel | null>(null), previewWork = useRef(new Map<string, AbortController>());
  const updateDrafts = useCallback(() => { if (alive.current) setDrafts(new Map(pending.current)); }, []);
  const broadcast = useCallback(() => { try { channel.current?.postMessage({ type: 'changed' }); } catch { /* No IDs, prompts, media, credentials, or details are broadcast. */ } }, []);
  const refresh = useCallback(async () => {
    const id = ++revision.current;
    if (alive.current) setRefreshing(true);
    try {
      const result = await deviceGallery.list();
      if (!alive.current || revision.current !== id) return;
      setItems(result.items); setUnreadable(result.unreadable); setError(null);
    } catch (failure) { if (alive.current && revision.current === id) setError(galleryError(failure, 'UNAVAILABLE')); }
    finally { if (alive.current && revision.current === id) { setLoading(false); setRefreshing(false); } }
  }, []);
  useEffect(() => {
    alive.current = true; void refresh();
    try { channel.current = new BroadcastChannel(CHANNEL); channel.current.onmessage = (event: MessageEvent<unknown>) => { if (event.data && typeof event.data === 'object' && 'type' in event.data && event.data.type === 'changed') void refresh(); }; } catch { /* The refresh button/focus refresh work without BroadcastChannel. */ }
    const visible = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('focus', visible); document.addEventListener('visibilitychange', visible);
    return () => { alive.current = false; revision.current += 1; channel.current?.close(); channel.current = null; window.removeEventListener('focus', visible); document.removeEventListener('visibilitychange', visible); for (const abort of previewWork.current.values()) abort.abort(); previewWork.current.clear(); };
  }, [refresh]);
  const saveDraft = useCallback(async (id: string) => {
    const draft = pending.current.get(id);
    if (!draft || writing.current.has(id)) return;
    writing.current.add(id); pending.current.set(id, { file: draft.file, state: 'saving' }); updateDrafts();
    try {
      const saved = await deviceGallery.save(draft.file);
      pending.current.delete(id); revision.current += 1;
      if (alive.current) { setItems((previous) => [...previous.filter((item) => item.id !== id), saved]); setError(null); setLoading(false); setRefreshing(false); }
      updateDrafts(); broadcast(); void refresh();
      // A failed/unsupported preview never makes the complete original disappear or become unsaved.
      if (!alive.current) return;
      const abort = new AbortController(); previewWork.current.set(id, abort);
      void createGalleryPreview(draft.file.blob, saved.kind, abort.signal).then(async (preview) => {
        if (!abort.signal.aborted && alive.current && await deviceGallery.preview(id, preview)) { broadcast(); void refresh(); }
      }).catch(() => {}).finally(() => { if (previewWork.current.get(id) === abort) previewWork.current.delete(id); });
    } catch (failure) {
      pending.current.set(id, { file: draft.file, state: 'unsaved', error: galleryError(failure, 'WRITE_FAILED') }); updateDrafts();
    } finally { writing.current.delete(id); }
  }, [broadcast, refresh, updateDrafts]);
  const capture = useCallback((input: NewGalleryResult) => {
    try {
      const file = makeGalleryFile(input);
      pending.current.set(file.item.id, { file, state: 'saving' }); updateDrafts(); void saveDraft(file.item.id);
      return file.item.id;
    } catch { return null; /* The studio's current validated file remains downloadable even if metadata preparation fails. */ }
  }, [saveDraft, updateDrafts]);
  const read = useCallback(async (id: string, preview = false) => {
    const draft = pending.current.get(id);
    if (draft) return preview ? null : draft.file.blob;
    return deviceGallery.read(id, preview);
  }, []);
  const remove = useCallback(async (id: string) => {
    if (writing.current.has(id)) throw new GalleryStorageError('BUSY');
    if (pending.current.has(id)) { pending.current.delete(id); updateDrafts(); return; }
    await deviceGallery.remove(id); // Only report success after all file/preview/metadata deletes commit.
    previewWork.current.get(id)?.abort(); previewWork.current.delete(id); revision.current += 1;
    if (alive.current) setItems((previous) => previous.filter((item) => item.id !== id));
    broadcast(); void refresh();
  }, [broadcast, refresh, updateDrafts]);
  const entries = useMemo<GalleryEntry[]>(() => {
    const merged = new Map(items.map((item) => [item.id, { ...item, saveState: 'saved' as const } as GalleryEntry]));
    for (const [id, draft] of drafts) merged.set(id, { ...draft.file.item, saveState: draft.state, saveError: draft.error });
    return [...merged.values()].sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id));
  }, [items, drafts]);
  return <GalleryContext.Provider value={{ entries, loading, refreshing, error, unreadable, capture, retrySave: saveDraft, read, remove, refresh }}>{children}</GalleryContext.Provider>;
}
export function useGallery() {
  const context = useContext(GalleryContext);
  if (!context) throw new Error('useGallery must be used inside GalleryProvider.');
  return context;
}
