import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { deleteDB, openDB } from 'idb';
import { createGalleryStore, GalleryStorageError, makeGalleryFile, type GalleryKind, type NewGalleryResult } from '../client/src/lib/gallery-store';
import { createDeviceVault } from '../client/src/lib/device-vault';

const fixtures = {
  'image/png': await readFile(new URL('./fixtures/image.png', import.meta.url)),
  'image/jpeg': await readFile(new URL('./fixtures/image.jpg', import.meta.url)),
  'image/webp': await readFile(new URL('./fixtures/image.webp', import.meta.url)),
  'video/mp4': await readFile(new URL('./fixtures/video.mp4', import.meta.url)),
};
function input(mime: keyof typeof fixtures = 'image/png'): NewGalleryResult {
  const extension = mime === 'image/jpeg' ? 'jpg' : mime.split('/')[1];
  return { kind: mime === 'video/mp4' ? 'video' : 'image', blob: new Blob([fixtures[mime]], { type: mime }), provider: 'fal', modelId: 'historical/model-no-longer-in-catalog', modelName: 'A historical model', prompt: 'A locally saved creation.', aspectRatio: '1:1', filename: `vexa-fal-123.${extension}` };
}
function fixture() {
  const name = `gallery-test-${crypto.randomUUID()}`, store = createGalleryStore(name);
  return { name, store, cleanup: async () => { await store.close(); await deleteDB(name); } };
}
for (const mime of Object.keys(fixtures) as (keyof typeof fixtures)[]) {
  test(`Gallery persists exact ${mime} bytes, not an expiring URL, across closing and reopening`, async () => {
    const { name, store, cleanup } = fixture(); const file = makeGalleryFile(input(mime));
    const oldFetch = globalThis.fetch; let calls = 0;
    globalThis.fetch = async () => { calls += 1; throw new Error('No provider or backend access is allowed'); };
    try {
      await store.save(file); await store.close();
      const reopened = createGalleryStore(name);
      try {
        assert.deepEqual((await reopened.list()).items, [file.item]);
        const blob = await reopened.read(file.item.id); assert.ok(blob instanceof Blob);
        assert.equal(blob.type, mime); assert.deepEqual(Buffer.from(await blob.arrayBuffer()), fixtures[mime]);
        assert.equal(calls, 0);
      } finally { await reopened.close(); }
    } finally { globalThis.fetch = oldFetch; await cleanup(); }
  });
}
test('Gallery metadata is whitelisted and lightweight: no keys, account details, provider URLs, jobs, or Blob in the index', async () => {
  const { name, store, cleanup } = fixture();
  const extra = { ...input(), credentials: { apiKey: 'FAKE_KEY_NOT_FOR_STORAGE', accountId: 'FAKE_ACCOUNT_NOT_FOR_STORAGE' }, outputUrl: 'https://provider.example/expired', url: 'blob:old-page-only', jobId: 'remote-job-not-for-gallery' };
  try {
    const file = makeGalleryFile(extra); await store.save(file);
    const raw = await openDB(name);
    const metadata = await raw.get('items', file.item.id), asset = await raw.get('files', file.item.id);
    assert.equal(metadata.blob, undefined); assert.ok(asset.blob instanceof Blob);
    const serialized = JSON.stringify(metadata);
    for (const secret of ['FAKE_KEY_NOT_FOR_STORAGE', 'FAKE_ACCOUNT_NOT_FOR_STORAGE', 'https://provider.example', 'blob:old-page', 'remote-job-not-for-gallery']) assert.equal(serialized.includes(secret), false);
    assert.deepEqual([...raw.objectStoreNames], ['files', 'items', 'previews']); raw.close();
  } finally { await cleanup(); }
});
test('newest-first listing preserves both kinds/providers; same-ID retry is idempotent and keeps the original preview', async () => {
  const { store, cleanup } = fixture();
  try {
    const a = makeGalleryFile(input()), b = makeGalleryFile({ ...input('video/mp4'), provider: 'replicate' });
    a.item.createdAt = 100; b.item.createdAt = 200;
    await store.save(a); await store.save(b);
    const preview = new Blob([fixtures['image/jpeg']], { type: 'image/jpeg' });
    await store.preview(a.item.id, { blob: preview, width: 2, height: 2 }); await store.save(a);
    const items = (await store.list()).items;
    assert.deepEqual(items.map((item) => item.id), [b.item.id, a.item.id]); assert.equal(items[1].previewBytes, preview.size);
    assert.deepEqual(Buffer.from(await (await store.read(a.item.id))!.arrayBuffer()), fixtures['image/png']);
  } finally { await cleanup(); }
});
test('deletion atomically removes file, preview, and details, leaving other creations and credential storage independent', async () => {
  const { name, store, cleanup } = fixture(), vaultName = `${name}-credentials`, vault = createDeviceVault(vaultName);
  try {
    await vault.save('fal', { apiKey: 'fake-gallery-independent-key' });
    const first = makeGalleryFile(input()), second = makeGalleryFile(input('video/mp4'));
    await store.save(first); await store.save(second); await store.preview(first.item.id, { blob: new Blob([fixtures['image/jpeg']], { type: 'image/jpeg' }) });
    await store.remove(first.item.id); await store.remove(first.item.id);
    assert.equal(await store.read(first.item.id), null); assert.equal(await store.read(first.item.id, true), null);
    assert.deepEqual((await store.list()).items.map((item) => item.id), [second.item.id]);
    const raw = await openDB(name); for (const storeName of ['items', 'files', 'previews']) assert.equal(await raw.get(storeName, first.item.id), undefined); raw.close();
    assert.equal((await vault.read('fal'))?.apiKey, 'fake-gallery-independent-key');
    await vault.remove('fal'); assert.ok(await store.read(second.item.id));
  } finally { await vault.close(); await deleteDB(vaultName); await cleanup(); }
});
test('a late or failed optional preview cannot resurrect a deleted file or evict an original', async () => {
  const { store, cleanup } = fixture();
  try {
    const file = makeGalleryFile(input('video/mp4')); await store.save(file);
    assert.equal(await store.preview(file.item.id, { blob: new Blob(['not a supported thumbnail'], { type: 'image/svg+xml' }) }), false);
    assert.ok(await store.read(file.item.id));
    await store.remove(file.item.id);
    assert.equal(await store.preview(file.item.id, { blob: new Blob([fixtures['image/jpeg']], { type: 'image/jpeg' }) }), false);
    assert.deepEqual((await store.list()).items, []);
  } finally { await cleanup(); }
});
test('quota failure rolls back the whole new save, preserves old files, and permits a same-ID local retry', async () => {
  const { store, cleanup } = fixture(); const original = IDBObjectStore.prototype.add;
  try {
    const previous = makeGalleryFile(input()), next = makeGalleryFile(input('video/mp4')); await store.save(previous);
    IDBObjectStore.prototype.add = function (...args: Parameters<IDBObjectStore['add']>) { if (this.name === 'files') throw new DOMException('Fake secret must not leak', 'QuotaExceededError'); return original.apply(this, args); };
    await assert.rejects(store.save(next), (error: unknown) => error instanceof GalleryStorageError && error.code === 'QUOTA' && !error.message.includes('Fake secret'));
    IDBObjectStore.prototype.add = original;
    assert.deepEqual((await store.list()).items.map((item) => item.id), [previous.item.id]); assert.equal(await store.read(next.item.id), null);
    await store.save(next); await store.save(next); assert.equal((await store.list()).items.length, 2);
  } finally { IDBObjectStore.prototype.add = original; await cleanup(); }
});
test('a failed delete rolls back all deletes and is never reported as success', async () => {
  const { store, cleanup } = fixture(); const original = IDBObjectStore.prototype.delete;
  try {
    const file = makeGalleryFile(input()); await store.save(file); await store.preview(file.item.id, { blob: new Blob([fixtures['image/jpeg']], { type: 'image/jpeg' }) });
    IDBObjectStore.prototype.delete = function (...args: Parameters<IDBObjectStore['delete']>) { if (this.name === 'files') throw new DOMException('Fake raw delete failure', 'QuotaExceededError'); return original.apply(this, args); };
    await assert.rejects(store.remove(file.item.id), (error: unknown) => error instanceof GalleryStorageError && error.code === 'DELETE_FAILED');
    IDBObjectStore.prototype.delete = original;
    assert.equal((await store.list()).items.length, 1); assert.ok(await store.read(file.item.id)); assert.ok(await store.read(file.item.id, true));
  } finally { IDBObjectStore.prototype.delete = original; await cleanup(); }
});
test('missing/corrupt original bytes are not replaced by provider fetches; metadata remains available for deletion', async () => {
  const { name, store, cleanup } = fixture();
  try {
    const file = makeGalleryFile(input()); await store.save(file); const raw = await openDB(name);
    await raw.put('files', { id: file.item.id, url: 'https://provider.example/expired' });
    await assert.rejects(store.read(file.item.id), (error: unknown) => error instanceof GalleryStorageError && error.code === 'UNREADABLE');
    assert.equal((await store.list()).items.length, 1); raw.close(); await store.remove(file.item.id);
    assert.equal((await store.list()).items.length, 0);
  } finally { await cleanup(); }
});
test('unreadable metadata does not hide readable creations or get overwritten silently', async () => {
  const { name, store, cleanup } = fixture();
  try {
    await store.save(makeGalleryFile(input())); const raw = await openDB(name);
    await raw.put('items', { id: 'corrupt-metadata', url: 'https://untrusted.example', prompt: '<script>not rendered</script>' });
    const listed = await store.list(); assert.equal(listed.items.length, 1); assert.equal(listed.unreadable, 1);
    assert.ok(await raw.get('items', 'corrupt-metadata')); raw.close();
    await store.remove('corrupt-metadata'); assert.equal((await store.list()).unreadable, 0);
  } finally { await cleanup(); }
});
test('simultaneous tabs save separate complete files without clobbering one another', async () => {
  const { name, store, cleanup } = fixture(), other = createGalleryStore(name);
  try {
    const a = makeGalleryFile(input()), b = makeGalleryFile(input('video/mp4')); await Promise.all([store.save(a), other.save(b)]);
    assert.equal((await other.list()).items.length, 2); assert.ok(await store.read(b.item.id)); assert.ok(await other.read(a.item.id));
  } finally { await other.close(); await cleanup(); }
});
test('unsupported formats, HTML, impossible metadata, URL-like filenames, and oversized files are never stored', async () => {
  const { store, cleanup } = fixture();
  try {
    for (const change of [{ blob: new Blob(['<svg/>'], { type: 'image/svg+xml' }) }, { filename: '../../image.png' }, { width: 9000 }, { kind: 'video' as GalleryKind }, { prompt: 'x'.repeat(2001) }]) assert.throws(() => makeGalleryFile({ ...input(), ...change }), GalleryStorageError);
    const file = makeGalleryFile(input());
    file.blob = new Blob(['<html>not an image</html>'], { type: 'image/png' }); file.item.bytes = file.blob.size;
    await assert.rejects(store.save(file), GalleryStorageError);
    file.blob = new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'image/png' }); file.item.bytes = file.blob.size;
    await assert.rejects(store.save(file), GalleryStorageError);
    assert.deepEqual((await store.list()).items, []);
  } finally { await cleanup(); }
});
test('blocked IndexedDB fails clearly without any localStorage, server, or provider fallback', async () => {
  const original = globalThis.indexedDB;
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: undefined });
  try {
    const store = createGalleryStore('gallery-test-unavailable');
    await assert.rejects(store.list(), (error: unknown) => error instanceof GalleryStorageError && error.code === 'UNAVAILABLE');
    await assert.rejects(store.save(makeGalleryFile(input())), GalleryStorageError);
  } finally { Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: original }); }
});

test('a contended open can take more than five seconds without reporting valid storage as unavailable', async (context) => {
  const { name, store, cleanup } = fixture(), holder = await openDB(name, 1);
  let blocked!: () => void;
  const waiting = new Promise<void>((resolve) => { blocked = resolve; });
  const deletion = deleteDB(name, { blocked });
  try {
    await waiting;
    context.mock.timers.enable({ apis: ['setTimeout'] });
    let settled = false;
    const listing = store.list(); void listing.then(() => { settled = true; }, () => { settled = true; });
    await Promise.resolve(); await Promise.resolve();
    context.mock.timers.tick(6000); await Promise.resolve(); await Promise.resolve();
    assert.equal(settled, false, 'Do not fail a healthy but delayed IndexedDB open at five seconds');
    holder.close(); await deletion;
    assert.deepEqual(await listing, { items: [], unreadable: 0 });
  } finally { context.mock.timers.reset(); holder.close(); await deletion; await cleanup(); }
});
test('an indefinitely blocked open has a bounded error and can be retried without a stale connection closing the retry', async (context) => {
  const { name, store, cleanup } = fixture(), holder = await openDB(name, 1);
  let blocked!: () => void;
  const waiting = new Promise<void>((resolve) => { blocked = resolve; });
  const deletion = deleteDB(name, { blocked });
  try {
    await waiting;
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const listing = assert.rejects(store.list(), (error: unknown) => error instanceof GalleryStorageError && error.code === 'UNAVAILABLE');
    await Promise.resolve(); await Promise.resolve();
    context.mock.timers.tick(15_000); await listing;
    holder.close(); await deletion;
    const file = makeGalleryFile(input()); await store.save(file);
    assert.deepEqual((await store.list()).items, [file.item]);
  } finally { context.mock.timers.reset(); holder.close(); await deletion; await cleanup(); }
});
test('a synchronous permission rejection is sanitized as unavailable and does not poison a later local-save retry', async () => {
  const { store, cleanup } = fixture(), original = IDBFactory.prototype.open;
  try {
    IDBFactory.prototype.open = function () { throw new DOMException('Raw permission details must not escape', 'SecurityError'); };
    const file = makeGalleryFile(input());
    await assert.rejects(store.save(file), (error: unknown) => error instanceof GalleryStorageError && error.code === 'UNAVAILABLE' && !error.message.includes('Raw permission'));
    IDBFactory.prototype.open = original;
    await store.save(file); await store.save(file);
    assert.deepEqual((await store.list()).items, [file.item]);
  } finally { IDBFactory.prototype.open = original; await cleanup(); }
});
