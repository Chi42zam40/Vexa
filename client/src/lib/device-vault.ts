import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { credentialError, isProviderId, normalizeCredentials, type ProviderCredentials, type ProviderId } from '../providers/types';

export const DEVICE_DATABASE = 'vexa-device-v1';
export interface EncryptedConnection {
  version: 1;
  iv: ArrayBuffer;
  ciphertext: ArrayBuffer;
  updatedAt: string;
}
interface VaultSchema extends DBSchema {
  connections: { key: ProviderId; value: EncryptedConnection };
  device: { key: 'encryption-key'; value: CryptoKey };
  preferences: { key: 'provider'; value: ProviderId };
}

export class DeviceVaultError extends Error {
  constructor(public readonly code: 'UNAVAILABLE' | 'UNREADABLE' | 'WRITE_FAILED') {
    super(code === 'UNREADABLE'
      ? 'This saved connection could not be read. It has not been overwritten. Delete it and add the key again if needed.'
      : code === 'WRITE_FAILED'
        ? 'The browser could not update device storage. No change was reported as saved or deleted. Check storage permissions and try again.'
        : 'Device storage is unavailable. Use HTTPS or localhost, enable browser storage, then reload. No plaintext storage fallback is used.');
    this.name = 'DeviceVaultError';
  }
}

export function isSecureDevice(): boolean {
  return globalThis.isSecureContext !== false && typeof globalThis.crypto?.subtle !== 'undefined';
}

/**
 * Browser-only encrypted persistence. The non-extractable key also stays in this origin's
 * IndexedDB. This limits at-rest exposure, NOT access by compromised same-origin scripts
 * or browser extensions. There is deliberately no server sync or plaintext fallback.
 */
export function createDeviceVault(name = DEVICE_DATABASE) {
  let database: Promise<IDBPDatabase<VaultSchema>> | null = null;
  const encoder = new TextEncoder();
  const associatedData = (provider: ProviderId) => encoder.encode(`vexa:connection:v1:${provider}`);

  async function db() {
    if (!isSecureDevice() || typeof globalThis.indexedDB === 'undefined') throw new DeviceVaultError('UNAVAILABLE');
    if (!database) {
      let expired = false;
      let timer: ReturnType<typeof setTimeout>;
      const opening = Promise.resolve().then(() => openDB<VaultSchema>(name, 1, {
        upgrade(store) {
          store.createObjectStore('connections');
          store.createObjectStore('device');
          store.createObjectStore('preferences');
        },
        blocking() { void opening.then((store) => store.close()).catch(() => {}); if (database === connection) database = null; },
        terminated() { if (database === connection) database = null; },
      }));
      void opening.then((store) => { if (expired) store.close(); }).catch(() => {});
      const connection: Promise<IDBPDatabase<VaultSchema>> = Promise.race([
        opening,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => { expired = true; reject(new DeviceVaultError('UNAVAILABLE')); }, 15_000);
        }),
      ]).catch(() => { if (database === connection) database = null; throw new DeviceVaultError('UNAVAILABLE'); }).finally(() => clearTimeout(timer));
      database = connection;
    }
    return database;
  }

  async function encryptionKey(store: IDBPDatabase<VaultSchema>, create: boolean): Promise<CryptoKey> {
    const existing = await store.get('device', 'encryption-key');
    if (existing) {
      if (existing.type !== 'secret' || existing.extractable || existing.algorithm.name !== 'AES-GCM') throw new DeviceVaultError('UNREADABLE');
      return existing;
    }
    if (!create) throw new DeviceVaultError('UNREADABLE');
    // Generate BEFORE opening the transaction. Only IDB work is awaited inside it.
    const candidate = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const transaction = store.transaction('device', 'readwrite');
    const winner = await transaction.store.get('encryption-key');
    if (!winner) await transaction.store.put(candidate, 'encryption-key');
    await transaction.done;
    return winner ?? candidate; // Concurrent tabs must use the same persisted device key.
  }

  return {
    async summary(): Promise<{ saved: ProviderId[]; provider: ProviderId }> {
      try {
        const store = await db();
        const [keys, preference] = await Promise.all([store.getAllKeys('connections'), store.get('preferences', 'provider')]);
        return { saved: keys.filter(isProviderId), provider: isProviderId(preference) ? preference : 'fal' };
      } catch { throw new DeviceVaultError('UNAVAILABLE'); }
    },
    async select(provider: ProviderId): Promise<void> {
      try { await (await db()).put('preferences', provider, 'provider'); }
      catch { throw new DeviceVaultError('WRITE_FAILED'); }
    },
    async read(provider: ProviderId): Promise<ProviderCredentials | null> {
      try {
        const store = await db();
        const record = await store.get('connections', provider);
        if (!record) return null;
        if (record.version !== 1 || !(record.iv instanceof ArrayBuffer) || record.iv.byteLength !== 12
            || !(record.ciphertext instanceof ArrayBuffer) || record.ciphertext.byteLength > 16_384) {
          throw new DeviceVaultError('UNREADABLE');
        }
        const key = await encryptionKey(store, false);
        const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: record.iv, additionalData: associatedData(provider) }, key, record.ciphertext);
        const value: unknown = JSON.parse(new TextDecoder().decode(plaintext));
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new DeviceVaultError('UNREADABLE');
        const fields = value as Record<string, unknown>;
        const allowed = provider === 'cloudflare' ? ['apiKey', 'accountId'] : ['apiKey'];
        if (Object.keys(fields).some((field) => !allowed.includes(field)) || typeof fields.apiKey !== 'string'
            || (provider === 'cloudflare' && typeof fields.accountId !== 'string')) throw new DeviceVaultError('UNREADABLE');
        const credentials = { apiKey: fields.apiKey, ...(provider === 'cloudflare' ? { accountId: fields.accountId as string } : {}) };
        if (credentialError(provider, credentials)) throw new DeviceVaultError('UNREADABLE');
        return normalizeCredentials(provider, credentials);
      } catch (error) {
        if (error instanceof DeviceVaultError) throw error;
        throw new DeviceVaultError('UNREADABLE');
      }
    },
    async save(provider: ProviderId, value: ProviderCredentials): Promise<void> {
      if (credentialError(provider, value)) throw new DeviceVaultError('WRITE_FAILED');
      try {
        const store = await db();
        const key = await encryptionKey(store, true);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const ciphertext = await crypto.subtle.encrypt(
          { name: 'AES-GCM', iv, additionalData: associatedData(provider) }, key,
          encoder.encode(JSON.stringify(normalizeCredentials(provider, value))),
        );
        await store.put('connections', { version: 1, iv: iv.buffer, ciphertext, updatedAt: new Date().toISOString() }, provider);
      } catch (error) {
        if (error instanceof DeviceVaultError) throw error;
        throw new DeviceVaultError('WRITE_FAILED');
      }
    },
    async remove(provider: ProviderId): Promise<void> {
      try { await (await db()).delete('connections', provider); }
      catch { throw new DeviceVaultError('WRITE_FAILED'); }
    },
    async close(): Promise<void> {
      const closing = database; database = null;
      try { (await closing)?.close(); } catch { /* No credentials or diagnostics are logged. */ }
    },
  };
}

export const deviceVault = createDeviceVault();
