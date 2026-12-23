import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mock, test } from 'node:test';
import { requestImage } from '../client/src/lib/image-api.js';
import { ImageGenerationError } from '../shared/image-errors.js';

const input = { provider: 'fal', model: 'fal-ai/flux/schnell', prompt: 'An intentionally fake test prompt.', aspectRatio: '1:1' } as const;
const credentials = { apiKey: 'not-a-real-client-test-key' };

for (const [extension, mime] of [['png', 'image/png'], ['jpg', 'image/jpeg'], ['webp', 'image/webp']] as const) {
  test(`client preserves exact ${mime} bytes/type without trusting response filenames or URLs`, async () => {
    const bytes = await readFile(new URL(`./fixtures/image.${extension}`, import.meta.url));
    let calls = 0;
    const fetch = mock.method(globalThis, 'fetch', async (url: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
      calls += 1;
      assert.equal(url, '/api/generate/image'); assert.equal(init?.method, 'POST');
      assert.equal(init?.credentials, 'omit'); assert.equal(init?.redirect, 'error'); assert.equal(init?.cache, 'no-store'); assert.equal(init?.referrerPolicy, 'no-referrer');
      assert.deepEqual(JSON.parse(String(init?.body)), { ...input, credentials });
      return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': mime, 'Content-Disposition': 'attachment; filename="unsafe-name.html"', Location: 'https://do-not-follow.example' } });
    });
    try {
      const blob = await requestImage(input, credentials, new AbortController().signal);
      assert.equal(blob.type, mime); assert.deepEqual(Buffer.from(await blob.arrayBuffer()), bytes); assert.equal(calls, 1);
    } finally { fetch.mock.restore(); }
  });
}

test('client error codes use own-property static messages and bounded safe Retry-After, never provider strings', async () => {
  for (const code of ['INVALID_KEY', 'INSUFFICIENT_BALANCE', 'PROVIDER_RATE_LIMITED', '__proto__', 'toString']) {
    const fetch = mock.method(globalThis, 'fetch', async () => Response.json({ error: { code, message: credentials.apiKey, title: credentials.apiKey, url: 'https://evil.example' } }, { status: 429, headers: { 'Retry-After': '999999999' } }));
    try {
      await assert.rejects(() => requestImage(input, credentials, new AbortController().signal), (error: unknown) => {
        assert.ok(error instanceof ImageGenerationError); assert.ok(!error.message.includes(credentials.apiKey));
        assert.equal(error.retryAfter, 3600);
        assert.equal(error.code, ['__proto__', 'toString'].includes(code) ? 'PROVIDER_RATE_LIMITED' : code);
        return true;
      });
    } finally { fetch.mock.restore(); }
  }
});

test('client rejects non-image and oversized success bodies instead of reporting successful generation', async () => {
  for (const upstream of [new Response('<html>not an image</html>', { headers: { 'Content-Type': 'text/html' } }), new Response('x', { headers: { 'Content-Type': 'image/png', 'Content-Length': String(11 * 1024 * 1024) } })]) {
    const fetch = mock.method(globalThis, 'fetch', async () => upstream);
    try { await assert.rejects(() => requestImage(input, credentials, new AbortController().signal), ImageGenerationError); }
    finally { fetch.mock.restore(); }
  }
});

test('pre-cancelled image operations never transmit credentials or start provider work', async () => {
  let calls = 0;
  const fetch = mock.method(globalThis, 'fetch', async () => { calls += 1; return Response.json({}); });
  try {
    const abort = new AbortController(); abort.abort();
    await assert.rejects(requestImage(input, credentials, abort.signal), { name: 'AbortError' });
    assert.equal(calls, 0);
  } finally { fetch.mock.restore(); }
});

test('stopping image work covers stalled fetches and bodies, releases the reader, and never retries', async () => {
  for (const stall of ['fetch', 'body'] as const) {
    let arrived!: () => void, cancelled = false, calls = 0;
    const started = new Promise<void>((resolve) => { arrived = resolve; });
    const fetch = mock.method(globalThis, 'fetch', async () => {
      calls += 1;
      if (stall === 'fetch') { arrived(); return new Promise<Response>(() => {}); }
      return new Response(new ReadableStream<Uint8Array>({ pull() { arrived(); }, cancel() { cancelled = true; } }), { headers: { 'Content-Type': 'image/png' } });
    });
    try {
      const abort = new AbortController(), pending = requestImage(input, credentials, abort.signal);
      await started; abort.abort(); await assert.rejects(pending, { name: 'AbortError' });
      assert.equal(calls, 1); if (stall === 'body') assert.equal(cancelled, true);
    } finally { fetch.mock.restore(); }
  }
});
