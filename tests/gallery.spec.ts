import { readFile } from 'node:fs/promises';
import { expect as browserExpect, test, type Page } from '@playwright/test';
import type { GalleryItem } from '../client/src/lib/gallery-store';

declare global { interface Window { __galleryQuota?: boolean; __galleryDeleteFailure?: boolean; __galleryCreated?: { url: string; type: string; size: number }[]; __galleryRevoked?: string[]; __galleryReleaseSave?: () => void } }
// Local IndexedDB opens/transactions have a 15s budget, independent of the immediate studio download.
const expect = browserExpect.configure({ timeout: 20_000 });
const fakeKey = 'gallery-e2e-fake-key-not-real';
const png = await readFile(new URL('./fixtures/start-image.png', import.meta.url));
const mp4 = await readFile(new URL('./fixtures/video.mp4', import.meta.url));
const images = [{ mime: 'image/png', bytes: png }, { mime: 'image/jpeg', bytes: await readFile(new URL('./fixtures/image.jpg', import.meta.url)) }, { mime: 'image/webp', bytes: await readFile(new URL('./fixtures/image.webp', import.meta.url)) }];
async function connect(page: Page) {
  await page.goto('/#settings');
  await expect(page.getByLabel('API key', { exact: true })).toBeVisible();
  await page.getByLabel('API key', { exact: true }).fill(fakeKey);
  await page.getByRole('button', { name: 'Save on this device', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Saved on this device', exact: true })).toBeVisible();
}
async function image(page: Page, prompt = 'A warm green landscape saved for another day.', saved = true) {
  await page.getByRole('link', { name: 'Image', exact: true }).click();
  await page.getByLabel('Your prompt', { exact: true }).fill(prompt);
  await page.getByRole('button', { name: 'Generate image', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Download image', exact: true })).toBeVisible();
  if (saved) await expect(page.getByRole('status', { name: 'Gallery save status', exact: true })).toContainText('Full file saved on this device');
}
async function video(page: Page) {
  await page.getByRole('link', { name: 'Video', exact: true }).click();
  await page.getByLabel('Set the scene', { exact: true }).fill('The first frame comes to life, saved as a full MP4.');
  await page.getByLabel('Starting image (optional)', { exact: true }).setInputFiles('tests/fixtures/start-image.png');
  await expect(page.getByRole('img', { name: 'Selected starting frame', exact: true })).toBeVisible();
  await page.getByLabel('Duration', { exact: true }).selectOption('10');
  await page.getByRole('button', { name: 'Generate video', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Download video', exact: true })).toBeVisible();
  await expect(page.getByRole('status', { name: 'Gallery save status', exact: true })).toContainText('Full file saved on this device');
}
async function mockVideo(page: Page) {
  await page.route('**/api/generate/video', (route) => route.fulfill({ status: 202, json: { job: { id: 'remote-id-not-stored-in-gallery', status: 'succeeded', url: 'https://expired-provider.example/video.mp4' } } }));
  await page.route('**/api/generate/video/output', (route) => route.fulfill({ contentType: 'video/mp4', body: mp4 }));
}
async function download(page: Page, action: () => Promise<unknown>, bytes: Buffer) {
  const downloading = page.waitForEvent('download'); await action(); const file = await downloading;
  expect(await readFile((await file.path())!)).toEqual(bytes);
  expect(file.suggestedFilename()).toMatch(/^vexa-fal-\d+\.(png|jpg|webp|mp4)$/);
}
async function snapshot(page: Page) {
  return page.evaluate(() => new Promise<{ items: GalleryItem[]; files: { id: string; size: number; type: string }[]; previews: string[] }>((resolve, reject) => {
    const opening = indexedDB.open('vexa-gallery-v1', 1); opening.onerror = () => reject(new Error('Could not inspect test Gallery'));
    opening.onsuccess = () => {
      const db = opening.result, tx = db.transaction(['items', 'files', 'previews'], 'readonly');
      const items = tx.objectStore('items').getAll(), files = tx.objectStore('files').getAll(), previews = tx.objectStore('previews').getAllKeys();
      tx.oncomplete = () => { resolve({ items: items.result as GalleryItem[], files: files.result.map((file: { id: string; blob: Blob }) => ({ id: file.id, size: file.blob.size, type: file.blob.type })), previews: previews.result.map(String) }); db.close(); };
      tx.onerror = () => { db.close(); reject(new Error('Could not inspect test Gallery')); };
    };
  }));
}
for (const fixture of images) {
  test(`${fixture.mime}: completed image is device-saved and downloads exact original bytes after reload with no provider access or key`, async ({ page }) => {
    test.setTimeout(75_000); let creates = 0;
    await page.route('**/api/generate/image', (route) => { creates += 1; return route.fulfill({ contentType: fixture.mime, body: fixture.bytes }); });
    await connect(page); await image(page);
    await page.getByRole('button', { name: 'Clear generated image', exact: true }).click();
    await page.getByRole('link', { name: 'Gallery', exact: true }).click();
    await expect(page.getByRole('article')).toHaveCount(1);
    const saved = await snapshot(page); expect(saved.files).toHaveLength(1); expect(saved.files[0]).toMatchObject({ size: fixture.bytes.length, type: fixture.mime });
    expect(JSON.stringify(saved.items)).not.toMatch(/gallery-e2e-fake-key|https?:|blob:|credentials|accountId|apiKey/);
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('button', { name: 'Delete from this device', exact: true }).click();
    await expect(page.getByLabel('API key', { exact: true })).toHaveValue('');
    const providerCalls: string[] = [];
    await page.route(/\/api\/(?:providers|generate)\//, (route) => { providerCalls.push(route.request().url()); return route.abort(); });
    await page.getByRole('link', { name: 'Gallery', exact: true }).click(); await page.reload();
    await expect(page.getByRole('article')).toHaveCount(1);
    await page.getByRole('button', { name: 'View saved image', exact: true }).click();
    const viewer = page.getByRole('dialog', { name: 'Saved image', exact: true });
    await expect(viewer.getByRole('img')).toHaveJSProperty('complete', true);
    await expect(viewer.getByRole('link', { name: 'Download saved image', exact: true })).toBeVisible();
    await expect(viewer).toContainText('No API key or provider link is needed.');
    await download(page, () => viewer.getByRole('link', { name: 'Download saved image', exact: true }).click(), fixture.bytes);
    await page.keyboard.press('Escape');
    await download(page, () => page.getByRole('button', { name: 'Download saved image', exact: true }).click(), fixture.bytes);
    expect(creates).toBe(1); expect(providerCalls).toEqual([]);
    expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
  });
}

test('a completed MP4 saves the full output, not its starting frame/job/provider link, and plays/downloads after reload', async ({ page }) => {
  test.setTimeout(75_000); await mockVideo(page); await connect(page); await video(page);
  await page.getByRole('link', { name: 'Gallery', exact: true }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  const stored = await snapshot(page);
  expect(stored.files[0]).toMatchObject({ type: 'video/mp4', size: mp4.length });
  expect(stored.items[0]).toMatchObject({ kind: 'video', requestedDuration: 10, hasStartingImage: true, aspectRatio: 'source' });
  expect(JSON.stringify(stored.items)).not.toMatch(/remote-id-not-stored|expired-provider|data:image|apiKey|credentials/);
  await page.reload();
  await page.getByRole('button', { name: 'View saved video', exact: true }).click();
  const player = page.getByLabel('Saved video playback', { exact: true });
  await expect(player).toHaveJSProperty('videoWidth', 160); await expect(player).toHaveJSProperty('videoHeight', 120);
  await player.evaluate((element: HTMLVideoElement) => element.play());
  await expect.poll(() => player.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0);
  await download(page, () => page.getByRole('link', { name: 'Download saved video', exact: true }).click(), mp4);
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await expect(page.getByLabel('Saved video playback', { exact: true })).toHaveCount(0);
  await download(page, () => page.getByRole('button', { name: 'Download saved video', exact: true }).click(), mp4);
});

test('filters show actual counts; deletion is confirmed, survives refresh, and leaves the other file and API key intact', async ({ page }) => {
  test.setTimeout(90_000);
  await page.route('**/api/generate/image', (route) => route.fulfill({ contentType: 'image/png', body: png }));
  await mockVideo(page); await connect(page); await image(page, 'Keep the image until deletion is confirmed.'); await video(page);
  await page.getByRole('link', { name: 'Gallery', exact: true }).click();
  await expect(page.getByRole('article')).toHaveCount(2);
  const stored = await snapshot(page), deletingId = stored.items.find((item) => item.kind === 'image')!.id;
  await page.getByRole('button', { name: /^Videos/ }).click(); await expect(page.getByRole('article')).toHaveCount(1); await expect(page.getByRole('button', { name: 'View saved video', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Images/ }).click(); await expect(page.getByRole('article')).toHaveCount(1);
  await page.getByRole('button', { name: 'Delete saved image', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('API keys are unchanged');
  await page.getByRole('button', { name: 'Keep result', exact: true }).click(); await expect(page.getByRole('article')).toHaveCount(1);
  await page.getByRole('button', { name: 'Delete saved image', exact: true }).click();
  await page.getByRole('button', { name: 'Delete saved result', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Your next great image belongs here.', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^All creations/ }).click(); await expect(page.getByRole('article')).toHaveCount(1);
  await page.reload(); await expect(page.getByRole('article')).toHaveCount(1);
  const after = await snapshot(page); expect(after.items).toHaveLength(1); expect(after.files).toHaveLength(1); expect(after.previews).not.toContain(deletingId);
  expect(after.items[0].kind).toBe('video'); expect(after.files[0].id).not.toBe(deletingId);
  await page.getByRole('link', { name: 'Settings', exact: true }).click(); await expect(page.getByLabel('API key', { exact: true })).toHaveValue(fakeKey);
});

test('quota failure preserves the current file and old history, with a same-ID local retry across tabs and no extra generation', async ({ page }) => {
  test.setTimeout(90_000); let creates = 0;
  await page.addInitScript(() => {
    const original = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) { if (window.__galleryQuota && this.transaction.db.name === 'vexa-gallery-v1' && this.name === 'files') throw new DOMException('Do not render this raw quota message', 'QuotaExceededError'); return original.apply(this, args); };
  });
  await page.route('**/api/generate/image', (route) => { creates += 1; return route.fulfill({ contentType: 'image/png', body: png }); });
  await connect(page); await image(page, 'An earlier saved image.');
  await page.evaluate(() => { window.__galleryQuota = true; });
  await image(page, 'A second image that needs a local save retry.', false);
  await expect(page.getByRole('alert', { name: 'Gallery save failed', exact: true })).toContainText('no room');
  await expect(page.getByRole('alert', { name: 'Image generation error', exact: true })).toHaveCount(0);
  await download(page, () => page.getByRole('link', { name: 'Download image', exact: true }).click(), png);
  await page.getByRole('link', { name: 'Gallery', exact: true }).click();
  await expect(page.getByRole('article')).toHaveCount(2); await expect(page.getByText('1 result is not saved yet', { exact: true })).toBeVisible();
  const pending = page.getByRole('article').filter({ hasText: 'A second image' }), id = await pending.getAttribute('data-gallery-id');
  await download(page, () => pending.getByRole('button', { name: 'Download saved image', exact: true }).click(), png);
  expect((await snapshot(page)).items).toHaveLength(1);
  await page.evaluate(() => { window.__galleryQuota = false; });
  await pending.getByRole('button', { name: 'Retry local save', exact: true }).click();
  await expect(pending).toContainText('Saved on this device');
  expect((await snapshot(page)).items.map((item) => item.id)).toContain(id);
  await page.reload(); await expect(page.getByRole('article')).toHaveCount(2);
  await expect(page.locator('body')).not.toContainText('Do not render this raw quota message');
  expect(creates).toBe(2);
});

test('blocked Gallery storage does not block generation or the encrypted vault; temporary files stay downloadable with an honest warning', async ({ page }) => {
  test.setTimeout(75_000);
  await page.addInitScript(() => {
    const original = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (name, version) { if (name === 'vexa-gallery-v1') throw new DOMException('Raw fake blocked message', 'SecurityError'); return original.call(this, name, version); };
  });
  await page.route('**/api/generate/image', (route) => route.fulfill({ contentType: 'image/png', body: png }));
  await connect(page); await image(page, 'The current file survives a Gallery storage failure.', false);
  await expect(page.getByRole('alert', { name: 'Gallery save failed', exact: true })).toContainText('storage is unavailable');
  await page.getByRole('link', { name: 'Gallery', exact: true }).click(); await expect(page.getByRole('article')).toHaveCount(1);
  await expect(page.getByText('1 result is not saved yet', { exact: true })).toBeVisible();
  await download(page, () => page.getByRole('button', { name: 'Download saved image', exact: true }).click(), png);
  await page.getByRole('button', { name: 'Discard temporary result', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('has not been saved');
  await page.getByRole('button', { name: 'Discard temporary copy', exact: true }).click(); await expect(page.getByRole('article')).toHaveCount(0);
  await page.getByRole('link', { name: 'Settings', exact: true }).click(); await expect(page.getByLabel('API key', { exact: true })).toHaveValue(fakeKey);
  await expect(page.locator('body')).not.toContainText('Raw fake blocked message');
});

test('a failed local deletion is not reported as success and can be retried without losing the stored file', async ({ page }) => {
  test.setTimeout(75_000);
  await page.addInitScript(() => {
    const original = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (...args) { if (window.__galleryDeleteFailure && this.transaction.db.name === 'vexa-gallery-v1' && this.name === 'files') throw new DOMException('Do not echo raw delete failure', 'UnknownError'); return original.apply(this, args); };
  });
  await page.route('**/api/generate/image', (route) => route.fulfill({ contentType: 'image/png', body: png }));
  await connect(page); await image(page); await page.getByRole('link', { name: 'Gallery', exact: true }).click();
  await page.evaluate(() => { window.__galleryDeleteFailure = true; });
  await page.getByRole('button', { name: 'Delete saved image', exact: true }).click(); await page.getByRole('button', { name: 'Delete saved result', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('could not delete');
  expect((await snapshot(page)).files).toHaveLength(1);
  await page.evaluate(() => { window.__galleryDeleteFailure = false; });
  await page.getByRole('button', { name: 'Delete saved result', exact: true }).click();
  await expect(page.getByRole('article')).toHaveCount(0); expect((await snapshot(page)).files).toHaveLength(0);
});

test('cross-tab saves/deletes update an open collection and close/revoke a viewer of a deleted file', async ({ page, context }) => {
  test.setTimeout(90_000);
  await context.addInitScript(() => {
    window.__galleryCreated = []; window.__galleryRevoked = [];
    const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
    URL.createObjectURL = (value) => { const url = create.call(URL, value); if (value instanceof Blob) window.__galleryCreated!.push({ url, type: value.type, size: value.size }); return url; };
    URL.revokeObjectURL = (url) => { window.__galleryRevoked!.push(url); revoke.call(URL, url); };
  });
  await page.route('**/api/generate/image', (route) => route.fulfill({ contentType: 'image/png', body: png }));
  await connect(page);
  const other = await context.newPage(); await other.goto('/#gallery');
  await expect(other.getByRole('heading', { name: 'A blank canvas, for now.', exact: true })).toBeVisible();
  await image(page, 'This local result is visible in both open tabs.');
  await expect(other.getByRole('article')).toHaveCount(1);
  await other.getByRole('button', { name: 'View saved image', exact: true }).click();
  const file = other.getByRole('img', { name: /Saved image:/ }); await expect(file).toBeVisible(); const url = await file.getAttribute('src');
  await page.getByRole('link', { name: 'Gallery', exact: true }).click();
  await page.getByRole('button', { name: 'Delete saved image', exact: true }).click(); await page.getByRole('button', { name: 'Delete saved result', exact: true }).click();
  await expect(other.getByRole('article')).toHaveCount(0); await expect(other.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => other.evaluate((value) => window.__galleryRevoked!.includes(value!), url)).toBe(true);
  await other.close();
});

test('large collections paginate metadata without loading all original files, preserve old models, and escape prompts', async ({ page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    window.__galleryCreated = []; const create = URL.createObjectURL;
    URL.createObjectURL = (value) => { const url = create.call(URL, value); if (value instanceof Blob) window.__galleryCreated!.push({ url, type: value.type, size: value.size }); return url; };
  });
  await page.goto('/#gallery'); await expect(page.getByRole('heading', { name: 'A blank canvas, for now.', exact: true })).toBeVisible();
  await page.evaluate(async (base64) => new Promise<void>((resolve, reject) => {
    const opening = indexedDB.open('vexa-gallery-v1', 1); opening.onerror = () => reject(new Error('Test-only seed failure'));
    opening.onsuccess = () => {
      const db = opening.result, tx = db.transaction(['items', 'files'], 'readwrite'), bytes = Uint8Array.from(atob(base64), (value) => value.charCodeAt(0));
      for (let n = 0; n < 25; n += 1) {
        const id = `seed-${n}`, blob = new Blob([bytes], { type: 'image/png' });
        tx.objectStore('items').put({ version: 1, id, kind: 'image', createdAt: 1_800_000_000_000 + n, provider: 'fal', modelId: 'retired-model-not-in-live-picker', modelName: 'An older saved model', prompt: n === 24 ? '<img src="https://untrusted.example/never-fetch" onerror="alert(1)">' : `Saved creation ${n}`, aspectRatio: '1:1', filename: `vexa-fal-${n}.png`, mime: 'image/png', bytes: blob.size, previewBytes: 0 });
        tx.objectStore('files').put({ id, blob });
      }
      tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => { db.close(); reject(new Error('Test-only seed failure')); };
    };
  }), png.toString('base64'));
  await page.getByRole('button', { name: 'Refresh Gallery', exact: true }).click();
  await expect(page.getByRole('article')).toHaveCount(24);
  await expect(page.getByRole('article').first()).toContainText('<img src=');
  expect(await page.evaluate(() => window.__galleryCreated)).toEqual([]);
  await page.getByRole('button', { name: 'Show more results', exact: true }).click(); await expect(page.getByRole('article')).toHaveCount(25);
  await page.getByRole('button', { name: /^Videos/ }).click(); await expect(page.getByRole('article')).toHaveCount(0);
  await page.getByRole('button', { name: /^Images/ }).click(); await expect(page.getByRole('article')).toHaveCount(24);
  await page.getByRole('button', { name: 'View saved image', exact: true }).first().click();
  await expect(page.getByRole('dialog')).toContainText('An older saved model');
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Download saved image', exact: true })).toBeVisible();
  const url = await page.getByRole('dialog').getByRole('img').getAttribute('src'); expect(url).toMatch(/^blob:/);
  await expect(page.locator('img[src^="https://untrusted.example"]')).toHaveCount(0);
});


test('an accepted file keeps saving across app navigation, while a stalled thumbnail cannot hold the original or leak its URL', async ({ page }) => {
  test.setTimeout(90_000); let creates = 0;
  await page.addInitScript(() => {
    const buffer = Blob.prototype.arrayBuffer;
    const gate = new Promise<void>((resolve) => { window.__galleryReleaseSave = resolve; });
    Blob.prototype.arrayBuffer = function () { return this.size === 24 && this.type === '' ? gate.then(() => buffer.call(this)) : buffer.call(this); };
    // Simulate a canvas implementation that never calls back, without breaking image decoding.
    HTMLCanvasElement.prototype.toBlob = function () {};
    window.__galleryCreated = []; window.__galleryRevoked = [];
    const create = URL.createObjectURL, revoke = URL.revokeObjectURL;
    URL.createObjectURL = (value) => { const url = create.call(URL, value); if (value instanceof Blob) window.__galleryCreated!.push({ url, type: value.type, size: value.size }); return url; };
    URL.revokeObjectURL = (url) => { window.__galleryRevoked!.push(url); revoke.call(URL, url); };
  });
  await page.route('**/api/generate/image', (route) => { creates += 1; return route.fulfill({ contentType: 'image/png', body: png }); });
  await connect(page); await image(page, 'The complete original saves even without a thumbnail.', false);
  await expect(page.getByRole('status', { name: 'Gallery save status', exact: true })).toContainText('Saving the full file');
  await page.getByRole('link', { name: 'Gallery', exact: true }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  const id = await page.getByRole('article').getAttribute('data-gallery-id');
  await expect(page.getByRole('article')).toContainText('Saving full file');
  await page.getByRole('button', { name: 'View saved image', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('temporary in-app copy');
  await expect(page.getByRole('dialog').getByRole('img')).toHaveJSProperty('naturalWidth', 480);
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
  await page.evaluate(() => window.__galleryReleaseSave!());
  await expect(page.getByRole('article')).toContainText('Saved on this device');
  await download(page, () => page.getByRole('button', { name: 'Download saved image', exact: true }).click(), png);
  await expect.poll(() => page.evaluate(() => window.__galleryCreated!.filter(({ url }) => !window.__galleryRevoked!.includes(url)))).toEqual([]);
  const stored = await snapshot(page); expect(stored.items.map((item) => item.id)).toEqual([id]); expect(stored.files).toHaveLength(1); expect(stored.previews).toEqual([]);
  await page.reload(); await expect(page.getByRole('article')).toHaveCount(1);
  await page.evaluate(() => window.__galleryReleaseSave!());
  await download(page, () => page.getByRole('button', { name: 'Download saved image', exact: true }).click(), png);
  expect(creates).toBe(1);
});
