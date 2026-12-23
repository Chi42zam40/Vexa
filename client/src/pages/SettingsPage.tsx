import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, Check, CircleCheck, Eye, EyeOff, FlaskConical, Info, KeyRound, LoaderCircle, LockKeyhole, Monitor, ShieldCheck, Trash2, TriangleAlert, X } from 'lucide-react';
import { Dialog } from '../components/Dialog';
import { PageIntro } from '../components/PageIntro';
import { useStudio } from '../context/StudioContext';
import { ApiError } from '../lib/api';
import { testConnection } from '../lib/connection-api';
import { DeviceVaultError, isSecureDevice } from '../lib/device-vault';
import { providers } from '../lib/providers';
import { credentialError, normalizeCredentials, providerIds, type ProviderCredentials, type ProviderId } from '../providers/types';

export function SettingsPage() {
  const { provider, setProvider, vaultState, savedProviders, revisions } = useStudio();
  const info = providers[provider];

  return (
    <>
      <PageIntro eyebrow="MAKE YOURSELF AT HOME" title="Your studio. Your rules." description="Your providers, connected your way. Saved only in this browser." />
      <div className="settings-grid device-settings">
        <section className="studio-card connection-card">
          <div className="card-heading"><div><h2>Your connections</h2><p>One private connection per provider, on this device.</p></div><span className="device-only-badge"><Monitor size={13} />Device only</span></div>
          <div className="provider-picker">
            <fieldset className="provider-fieldset" disabled={vaultState === 'loading'}>
              <legend>Choose a provider</legend>
              <div className="provider-options">
                {providerIds.map((id) => (
                  <label key={id} className={`provider-option${id === provider ? ' selected' : ''}`}>
                    <input type="radio" name="provider" checked={id === provider} onChange={() => setProvider(id)} value={id} />
                    <span className={`provider-mark provider-${id}`} aria-hidden="true">{providers[id].mark}</span>
                    <span className="provider-option-text"><strong>{providers[id].name}</strong><span>{providers[id].description}</span></span>
                    {savedProviders.includes(id) && <span className="provider-saved-badge"><Check size={11} />Saved</span>}
                    <span className="provider-radio">{id === provider && <Check size={11} strokeWidth={3} />}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          {vaultState === 'loading' ? <div className="vault-loading" role="status"><LoaderCircle size={18} className="spinning" />Opening this device’s settings…</div> : <ConnectionEditor key={`${provider}:${revisions[provider]}`} provider={provider} saved={savedProviders.includes(provider)} storageReady={vaultState === 'ready'} />}
        </section>

        <div className="settings-aside connection-aside">
          <section className="provider-setup-card">
            <div className="provider-guide-heading"><span className={`provider-mark provider-${provider}`} aria-hidden="true">{info.mark}</span><div><span className="eyebrow">CONNECTION GUIDE</span><h2>{info.name}</h2></div></div>
            <p>{info.connection.instructions}</p>
            <div className="permission-note"><ShieldCheck size={16} /><p>{info.connection.permissions}</p></div>
            <div className="provider-guide-links"><a href={info.connection.keysUrl} target="_blank" rel="noopener noreferrer" className="text-button">Get a key or token<ArrowUpRight size={14} /></a><a href={info.connection.pricingUrl} target="_blank" rel="noopener noreferrer" className="text-button">Provider pricing<ArrowUpRight size={14} /></a><a href={info.connection.docsUrl} target="_blank" rel="noopener noreferrer" className="text-button">Official API docs<ArrowUpRight size={14} /></a></div>
            <div className="check-explainer"><h3><FlaskConical size={15} />What does the test do?</h3><p>{info.connection.testDescription}</p><p>A pass confirms only this read-only check—not balance, generation permissions, or access to every model.</p></div>
          </section>
          <section className="device-privacy-card">
            <span className="explainer-icon"><LockKeyhole size={28} strokeWidth={1.4} /></span>
            <p className="eyebrow">STORED HERE. USED ONLY WHEN YOU ASK.</p>
            <h2>Your key stays yours.</h2>
            <ul>{['Encrypted in this browser’s IndexedDB', 'No backend credential storage or logging', 'No automatic connection tests', 'No app credits, payments, or subscriptions'].map((item) => <li key={item}><CircleCheck size={15} />{item}</li>)}</ul>
            <p className="privacy-caveat">The encryption key also stays in this browser. This is not a password-locked vault: compromised browser scripts or extensions can still access your credentials. Use a trusted device and HTTPS.</p>
          </section>
          <p className="generation-scope-note"><Info size={14} />Gallery saves completed files on this device, separately from your encrypted connections. Deleting a key does not delete your Gallery.</p>
        </div>
      </div>
    </>
  );
}

function ConnectionEditor({ provider, saved, storageReady }: { provider: ProviderId; saved: boolean; storageReady: boolean }) {
  const { readCredentials, saveCredentials, deleteCredentials, notify } = useStudio();
  const info = providers[provider];
  const [apiKey, setApiKey] = useState('');
  const [accountId, setAccountId] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [loading, setLoading] = useState(saved && storageReady);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [testing, setTesting] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [readError, setReadError] = useState('');
  const [formError, setFormError] = useState('');
  const [result, setResult] = useState<{ ok: boolean; message: string; checkedAt?: string } | null>(null);
  const baseline = useRef<ProviderCredentials | null>(null);
  const controller = useRef<AbortController | null>(null);
  const operation = useRef(0);
  const alive = useRef(true);
  const secure = isSecureDevice();

  useEffect(() => {
    let active = true;
    alive.current = true;
    if (saved && storageReady) {
      void readCredentials(provider).then((credentials) => {
        if (!active) return;
        baseline.current = credentials;
        setApiKey(credentials?.apiKey ?? '');
        setAccountId(credentials?.accountId ?? '');
      }).catch((error: unknown) => {
        if (active) setReadError(error instanceof DeviceVaultError ? error.message : 'This saved connection could not be read. Delete it to add it again.');
      }).finally(() => { if (active) setLoading(false); });
    }
    return () => {
      active = false;
      alive.current = false;
      operation.current += 1;
      controller.current?.abort();
      baseline.current = null;
    };
  }, [provider, saved, storageReady, readCredentials]);

  const credentials = normalizeCredentials(provider, { apiKey, accountId });
  const dirty = credentials.apiKey !== (baseline.current?.apiKey ?? '') || (credentials.accountId ?? '') !== (baseline.current?.accountId ?? '');
  const busy = loading || saving || deleting;
  const hasFields = Boolean(apiKey.trim()) && (!info.connection.needsAccountId || Boolean(accountId.trim()));

  function invalidateTest() {
    operation.current += 1;
    controller.current?.abort();
    controller.current = null;
    setTesting(false);
    setResult(null);
    setFormError('');
  }

  function validate() {
    const error = credentialError(provider, credentials);
    setFormError(error ?? '');
    if (error) document.getElementById(!apiKey.trim() ? 'api-key' : info.connection.needsAccountId && !/^[a-f0-9]{32}$/i.test(accountId.trim()) ? 'account-id' : 'api-key')?.focus();
    return !error;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!validate() || !storageReady || !secure || busy || testing || !dirty) return;
    invalidateTest();
    setSaving(true);
    try {
      await saveCredentials(provider, credentials);
      notify('Connection encrypted and saved only on this device. Saving does not test the key.', 'success');
    } catch (error) {
      if (alive.current) setFormError(error instanceof DeviceVaultError ? error.message : 'The connection could not be saved on this device.');
    } finally { if (alive.current) setSaving(false); }
  }

  async function test() {
    if (!secure || busy || readError || !validate()) return;
    invalidateTest();
    const id = ++operation.current;
    const abort = new AbortController();
    controller.current = abort;
    setTesting(true);
    try {
      const check = await testConnection(provider, credentials, abort.signal);
      if (alive.current && operation.current === id) setResult({ ok: true, message: check.message, checkedAt: check.checkedAt });
    } catch (error) {
      if (alive.current && operation.current === id && !abort.signal.aborted) {
        setResult({ ok: false, message: error instanceof ApiError ? error.message : 'The connection could not be verified. Try again later.' });
      }
    } finally {
      if (alive.current && operation.current === id) { setTesting(false); controller.current = null; }
    }
  }

  async function remove() {
    invalidateTest();
    setDeleting(true);
    try {
      await deleteCredentials(provider);
      notify('Connection deleted from this device. The key has not been revoked at the provider.', 'success');
    } catch (error) {
      if (alive.current) {
        setFormError(error instanceof DeviceVaultError ? error.message : 'The connection could not be deleted. Try again.');
        setDeleteOpen(false);
      }
    } finally { if (alive.current) setDeleting(false); }
  }

  return (
    <>
      {/* Secrets intentionally have no native form names. Only the explicit fetch may send them. */}
      <form method="post" className="settings-form credential-editor" onSubmit={save} noValidate>
        <div className="connection-editor-heading"><h3>{saved ? 'Your saved connection' : 'Add your connection'}</h3><span className={`connection-state-badge${saved ? ' is-saved' : ''}`}>{saved ? <Check size={11} /> : <KeyRound size={11} />}{saved ? 'Saved on this device' : 'Not saved'}</span></div>
        {!storageReady && <div className="storage-warning" role="alert"><TriangleAlert size={17} /><p>Device storage is unavailable. Use HTTPS or localhost and enable browser storage, then reload. No plaintext fallback is used. {secure && 'You can still test an unsaved key.'}</p></div>}
        {readError && <div className="storage-warning" role="alert"><TriangleAlert size={17} /><p>{readError}</p></div>}
        {loading ? <div className="vault-loading" role="status"><LoaderCircle size={17} className="spinning" />Reading your encrypted connection…</div> : (
          <>
            <div className="field-group api-key-group"><div className="field-label-row"><label htmlFor="api-key">{info.connection.keyLabel}</label><span className="field-hint">Required</span></div>
              <div className="api-key-input"><input id="api-key" type={showKey ? 'text' : 'password'} value={apiKey} onChange={(event) => { invalidateTest(); setApiKey(event.target.value); }} placeholder={info.connection.placeholder} autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={2048} required disabled={saving || deleting || Boolean(readError)} aria-describedby="key-help" /><button type="button" className="icon-button" onClick={() => setShowKey((value) => !value)} aria-label={showKey ? 'Hide API key or token' : 'Show API key or token'} aria-pressed={showKey} disabled={saving || deleting || Boolean(readError)}>{showKey ? <EyeOff size={18} /> : <Eye size={18} />}</button></div>
              <p className="key-privacy-note" id="key-help"><LockKeyhole size={13} />Paste the secret only, without “Key” or “Bearer”. Saved connections are masked by default.</p>
            </div>
            {info.connection.needsAccountId && <div className="field-group account-id-group"><div className="field-label-row"><label htmlFor="account-id">Account ID</label><span className="field-hint">Required for Cloudflare</span></div><input id="account-id" className="account-id-input" value={accountId} onChange={(event) => { invalidateTest(); setAccountId(event.target.value); }} placeholder="Your 32-character Cloudflare Account ID" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={64} disabled={saving || deleting || Boolean(readError)} aria-describedby="account-help" /><p className="muted-small" id="account-help">Use the Account ID from Workers AI, then Use REST API. A Zone ID is not interchangeable.</p></div>}
            <div className="settings-save-row connection-actions">
              <button className="button button-primary" type="submit" disabled={!storageReady || !secure || busy || testing || !hasFields || !dirty || Boolean(readError)}>{saving ? <LoaderCircle size={16} className="spinning" /> : saved && !dirty ? <Check size={16} /> : <LockKeyhole size={16} />}{saving ? 'Saving…' : saved && !dirty ? 'Saved on this device' : saved ? 'Update connection' : 'Save on this device'}</button>
              <button type="button" className="button button-secondary" onClick={() => { if (testing) invalidateTest(); else void test(); }} disabled={!secure || busy || !hasFields || Boolean(readError)}>{testing ? <X size={16} /> : <FlaskConical size={16} />}{testing ? 'Cancel test' : 'Test connection'}</button>
            </div>
            <p className="connection-draft-note">{testing ? <><LoaderCircle size={12} className="spinning" />Running one read-only provider check…</> : dirty ? 'Unsaved changes. Testing does not save them.' : saved ? 'Saved does not mean verified. Run a test whenever you want to check access.' : 'Save locally, test first, or both. No test runs automatically.'}</p>
          </>
        )}
        {formError && <p className="connection-form-error" role="alert">{formError}</p>}
        {result && <div className={`connection-result ${result.ok ? 'check-passed' : 'check-failed'}`} role="status" aria-label="Connection test result">{result.ok ? <CircleCheck size={19} /> : <TriangleAlert size={19} />}<div><strong>{result.ok ? 'Read-only check passed' : 'Connection not verified'}</strong><p>{result.message}</p>{result.ok && <p>{dirty ? 'These changes are not saved. Save on this device to keep them.' : 'This result applies to the current key and account details.'} {result.checkedAt && <span>Checked {new Date(result.checkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.</span>}</p>}</div></div>}
        <div className="connection-transit-note"><Info size={15} /><p><strong>Stored only here. Sent only when you ask.</strong> A test sends these fields to {info.name} through the backend over HTTPS upstream. Generating may cost money and starts only when you click Generate. Your provider bills you directly. Video status checks use the same job and its provider’s saved key. The backend handles the key transiently, so use only a deployment you trust. It does not save, cache, or log these fields. Use HTTPS for your connection to Vexa too.</p></div>
        {saved && <div className="delete-connection-row"><div><strong>Remove this connection</strong><p>Deletes this provider’s key and account details from this browser.</p></div><button type="button" className="button button-danger-quiet" onClick={() => { invalidateTest(); setDeleteOpen(true); }} disabled={saving || deleting}><Trash2 size={15} />Delete</button></div>}
      </form>
      <Dialog open={deleteOpen} onClose={() => setDeleteOpen(false)} title={`Delete ${info.name} connection?`}>
        <p className="delete-dialog-copy">This removes the saved key and account details for {info.name} from this browser only. Your other providers are unchanged. It does not revoke the key at the provider or remove it from other devices.</p>
        <div className="delete-dialog-actions"><button type="button" className="button button-secondary" onClick={() => setDeleteOpen(false)} disabled={deleting}>Keep connection</button><button type="button" className="button button-danger" onClick={() => void remove()} disabled={deleting}>{deleting ? <LoaderCircle size={16} className="spinning" /> : <Trash2 size={16} />}Delete from this device</button></div>
      </Dialog>
    </>
  );
}
