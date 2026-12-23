import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openDB, deleteDB } from 'idb';
import { createDeviceVault, DeviceVaultError } from '../client/src/lib/device-vault';

const fakeKey = 'vault-test-only-not-a-real-provider-key';
const accountId = 'b'.repeat(32);
function fixture() {
  const name = `vexa-test-${crypto.randomUUID()}`;
  const vault = createDeviceVault(name);
  return { name, vault, cleanup: async () => { await vault.close(); await deleteDB(name); } };
}

test('connections and provider selection survive reopening; credentials are encrypted at rest', async () => {
  const { name, vault, cleanup } = fixture();
  try {
    await vault.save('cloudflare', { apiKey: ` ${fakeKey} `, accountId: accountId.toUpperCase() });
    await vault.select('cloudflare');
    await vault.close();
    const reopened = createDeviceVault(name);
    assert.deepEqual(await reopened.summary(), { saved: ['cloudflare'], provider: 'cloudflare' });
    assert.deepEqual(await reopened.read('cloudflare'), { apiKey: fakeKey, accountId });
    const raw = await openDB(name);
    const encrypted = await raw.get('connections', 'cloudflare');
    assert.equal(encrypted.apiKey, undefined);
    assert.equal(encrypted.accountId, undefined);
    assert.equal(encrypted.version, 1);
    assert.equal(encrypted.iv.byteLength, 12);
    assert.equal(new TextDecoder().decode(encrypted.ciphertext).includes(fakeKey), false);
    assert.equal(new TextDecoder().decode(encrypted.ciphertext).includes(accountId), false);
    const key: CryptoKey = await raw.get('device', 'encryption-key');
    assert.equal(key.extractable, false);
    assert.equal(key.algorithm.name, 'AES-GCM');
    await assert.rejects(crypto.subtle.exportKey('raw', key));
    raw.close();
    await reopened.close();
  } finally { await cleanup(); }
});

test('each provider is independent; deleting one leaves the others intact', async () => {
  const { vault, cleanup } = fixture();
  try {
    await vault.save('fal', { apiKey: fakeKey });
    await vault.save('replicate', { apiKey: 'another-fake-key' });
    await vault.save('cloudflare', { apiKey: 'fake-cloudflare-token', accountId });
    await vault.remove('cloudflare');
    assert.equal(await vault.read('cloudflare'), null);
    assert.deepEqual(await vault.read('fal'), { apiKey: fakeKey });
    assert.deepEqual(await vault.read('replicate'), { apiKey: 'another-fake-key' });
    assert.deepEqual((await vault.summary()).saved, ['fal', 'replicate']);
    await vault.remove('fal');
    assert.equal(await vault.read('fal'), null);
    assert.deepEqual(await vault.read('replicate'), { apiKey: 'another-fake-key' });
  } finally { await cleanup(); }
});

test('updating a connection uses a fresh IV and replaces only that record', async () => {
  const { name, vault, cleanup } = fixture();
  try {
    await vault.save('fal', { apiKey: fakeKey });
    const raw = await openDB(name);
    const first = await raw.get('connections', 'fal');
    await vault.save('fal', { apiKey: 'updated-fake-key' });
    const second = await raw.get('connections', 'fal');
    assert.notDeepEqual(new Uint8Array(first.iv), new Uint8Array(second.iv));
    assert.deepEqual(await vault.read('fal'), { apiKey: 'updated-fake-key' });
    raw.close();
  } finally { await cleanup(); }
});

test('corrupt or swapped ciphertext fails closed, is not overwritten, and can still be deleted', async () => {
  const { name, vault, cleanup } = fixture();
  try {
    await vault.save('fal', { apiKey: fakeKey });
    const raw = await openDB(name);
    const original = await raw.get('connections', 'fal');
    await raw.put('connections', original, 'replicate');
    await assert.rejects(vault.read('replicate'), (error: unknown) => error instanceof DeviceVaultError && error.code === 'UNREADABLE');
    assert.deepEqual(await raw.get('connections', 'replicate'), original);
    await raw.put('connections', { ...original, ciphertext: new Uint8Array([1, 2, 3]).buffer }, 'fal');
    await assert.rejects(vault.read('fal'), (error: unknown) => error instanceof DeviceVaultError && error.code === 'UNREADABLE');
    await vault.remove('fal');
    assert.equal(await vault.read('fal'), null);
    raw.close();
  } finally { await cleanup(); }
});

test('two vault instances creating connections together agree on a single device key', async () => {
  const { name, vault, cleanup } = fixture();
  const other = createDeviceVault(name);
  try {
    await Promise.all([vault.save('fal', { apiKey: fakeKey }), other.save('replicate', { apiKey: 'second-tab-fake-key' })]);
    assert.deepEqual(await other.read('fal'), { apiKey: fakeKey });
    assert.deepEqual(await vault.read('replicate'), { apiKey: 'second-tab-fake-key' });
  } finally { await other.close(); await cleanup(); }
});

test('missing IndexedDB is handled without falling back to plaintext storage', async () => {
  const original = globalThis.indexedDB;
  Object.defineProperty(globalThis, 'indexedDB', { value: undefined, configurable: true, writable: true });
  try {
    const vault = createDeviceVault('unavailable-test-only');
    await assert.rejects(vault.summary(), (error: unknown) => error instanceof DeviceVaultError && error.code === 'UNAVAILABLE');
    await assert.rejects(vault.save('fal', { apiKey: fakeKey }), DeviceVaultError);
  } finally { Object.defineProperty(globalThis, 'indexedDB', { value: original, configurable: true, writable: true }); }
});

test('a failed delete is not reported as success and does not clear the saved record', async () => {
  const { vault, cleanup } = fixture();
  const original = IDBObjectStore.prototype.delete;
  try {
    await vault.save('fal', { apiKey: fakeKey });
    IDBObjectStore.prototype.delete = function () { throw new DOMException('simulated device failure', 'QuotaExceededError'); };
    await assert.rejects(vault.remove('fal'), (error: unknown) => error instanceof DeviceVaultError && error.code === 'WRITE_FAILED');
    IDBObjectStore.prototype.delete = original;
    assert.deepEqual(await vault.read('fal'), { apiKey: fakeKey });
  } finally { IDBObjectStore.prototype.delete = original; await cleanup(); }
});

test('invalid Cloudflare details cannot be saved', async () => {
  const { vault, cleanup } = fixture();
  try {
    await assert.rejects(vault.save('cloudflare', { apiKey: fakeKey, accountId: 'bad-account-id' }), DeviceVaultError);
    assert.deepEqual((await vault.summary()).saved, []);
  } finally { await cleanup(); }
});

test('a delayed vault open is allowed to finish after five seconds without being mistaken for blocked storage', async (context) => {
  const { name, vault, cleanup } = fixture(), holder = await openDB(name, 1);
  let blocked!: () => void, settled = false;
  const waiting = new Promise<void>((resolve) => { blocked = resolve; });
  const deletion = deleteDB(name, { blocked });
  try {
    await waiting;
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const summary = vault.summary(); void summary.then(() => { settled = true; }, () => { settled = true; });
    await Promise.resolve(); await Promise.resolve();
    context.mock.timers.tick(6000); await Promise.resolve(); await Promise.resolve();
    assert.equal(settled, false);
    holder.close(); await deletion;
    assert.deepEqual(await summary, { saved: [], provider: 'fal' });
  } finally { context.mock.timers.reset(); holder.close(); await deletion; await cleanup(); }
});

test('an indefinitely blocked vault fails safely and a stale opening cannot poison the next attempt', async (context) => {
  const { name, vault, cleanup } = fixture(), holder = await openDB(name, 1);
  let blocked!: () => void;
  const waiting = new Promise<void>((resolve) => { blocked = resolve; });
  const deletion = deleteDB(name, { blocked });
  try {
    await waiting;
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const summary = assert.rejects(vault.summary(), (error: unknown) => error instanceof DeviceVaultError && error.code === 'UNAVAILABLE');
    await Promise.resolve(); await Promise.resolve();
    context.mock.timers.tick(15_000); await summary;
    holder.close(); await deletion;
    await vault.save('fal', { apiKey: fakeKey });
    assert.deepEqual(await vault.read('fal'), { apiKey: fakeKey });
    assert.deepEqual(await vault.summary(), { saved: ['fal'], provider: 'fal' });
  } finally { context.mock.timers.reset(); holder.close(); await deletion; await cleanup(); }
});

test('synchronous vault permission failures are sanitized and do not permanently poison a subsequent open', async () => {
  const { vault, cleanup } = fixture(), original = IDBFactory.prototype.open;
  try {
    IDBFactory.prototype.open = function () { throw new DOMException(`Raw private error ${fakeKey}`, 'SecurityError'); };
    await assert.rejects(vault.summary(), (error: unknown) => error instanceof DeviceVaultError && error.code === 'UNAVAILABLE' && !error.message.includes(fakeKey));
    IDBFactory.prototype.open = original;
    await vault.save('fal', { apiKey: fakeKey });
    assert.deepEqual(await vault.read('fal'), { apiKey: fakeKey });
  } finally { IDBFactory.prototype.open = original; await cleanup(); }
});
