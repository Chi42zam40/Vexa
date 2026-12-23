import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { mock, test } from 'node:test';
import { checkVideo, retrieveVideo, submitVideo } from '../client/src/lib/video-api.js';
import { VideoGenerationError } from '../shared/video-errors.js';
import { MAX_VIDEO_BYTES } from '../shared/video-models.js';
const key = 'client-video-not-a-real-key';
const credentials = { apiKey: key };
const input = { provider: 'fal', model: 'fal-ai/kling-video/v2.5-turbo/pro', prompt: 'A test video.', duration: 5, aspectRatio: '16:9' } as const;
const reference = { provider: 'fal', model: input.model, jobId: 'client-test-job' } as const;
const video = await readFile(new URL('./fixtures/video.mp4', import.meta.url));

test('video client uses same-origin POST JSON for create, checks, and output, with no arbitrary URL or retry', async () => {
  const calls: string[] = [];
  const fetch = mock.method(globalThis, 'fetch', async (url: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
    calls.push(String(url));
    assert.equal(init?.method, 'POST'); assert.equal(init?.credentials, 'omit'); assert.equal(init?.cache, 'no-store'); assert.equal(init?.redirect, 'error'); assert.equal(init?.referrerPolicy, 'no-referrer');
    assert.deepEqual(JSON.parse(String(init?.body)), { ...(String(url) === '/api/generate/video' ? input : reference), credentials });
    if (String(url).endsWith('/output')) return new Response(new Uint8Array(video), { headers: { 'Content-Type': 'video/mp4', 'Content-Disposition': 'attachment; filename=untrusted.html' } });
    return Response.json({ job: { id: reference.jobId, status: 'processing', queuePosition: 2, logs: key, url: `https://evil.example/${key}` } });
  });
  try {
    const signal = new AbortController().signal;
    assert.deepEqual(await submitVideo(input, credentials, signal), { id: reference.jobId, status: 'processing', queuePosition: 2 });
    assert.deepEqual(await checkVideo(reference, credentials, signal), { id: reference.jobId, status: 'processing', queuePosition: 2 });
    const blob = await retrieveVideo(reference, credentials, signal);
    assert.equal(blob.type, 'video/mp4'); assert.deepEqual(Buffer.from(await blob.arrayBuffer()), video);
    assert.deepEqual(calls, ['/api/generate/video', '/api/generate/video/status', '/api/generate/video/output']);
  } finally { fetch.mock.restore(); }
});

test('video client rejects malformed/stale job references and unknown job statuses', async () => {
  for (const data of [{ job: { id: '../other', status: 'queued' } }, { job: { id: 'other-job', status: 'processing' } }, { job: { id: reference.jobId, status: 'toString' } }, { success: true }]) {
    const fetch = mock.method(globalThis, 'fetch', async () => Response.json(data));
    try { await assert.rejects(() => checkVideo(reference, credentials, new AbortController().signal), { code: 'INVALID_PROVIDER_RESPONSE' }); }
    finally { fetch.mock.restore(); }
  }
});

test('video errors are static own-property messages with safe Retry-After, not raw provider text', async () => {
  for (const code of ['INVALID_KEY', 'INSUFFICIENT_BALANCE', 'PROVIDER_RATE_LIMITED', '__proto__', 'toString']) {
    const fetch = mock.method(globalThis, 'fetch', async () => Response.json({ error: { code, message: key, title: key, url: `https://evil.example/${key}` } }, { status: 429, headers: { 'Retry-After': '99999999' } }));
    try {
      await assert.rejects(() => submitVideo(input, credentials, new AbortController().signal), (error: unknown) => {
        assert.ok(error instanceof VideoGenerationError); assert.ok(!error.message.includes(key)); assert.equal(error.retryAfter, 3600);
        assert.equal(error.code, code === '__proto__' || code === 'toString' ? 'PROVIDER_RATE_LIMITED' : code); return true;
      });
    } finally { fetch.mock.restore(); }
  }
});

test('video client never turns HTML, wrong MIME, empty or oversized bytes into a downloadable MP4', async () => {
  for (const upstream of [new Response('<html>not video</html>', { headers: { 'Content-Type': 'video/mp4' } }), new Response(new Uint8Array(video), { headers: { 'Content-Type': 'text/html' } }), new Response('', { headers: { 'Content-Type': 'video/mp4' } }), new Response('huge', { headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(MAX_VIDEO_BYTES + 1) } })]) {
    const fetch = mock.method(globalThis, 'fetch', async () => upstream);
    try { await assert.rejects(() => retrieveVideo(reference, credentials, new AbortController().signal), VideoGenerationError); }
    finally { fetch.mock.restore(); }
  }
});

test('pausing a video check aborts even a stalled response body and does not retry it', async () => {
  let calls = 0, arrived!: () => void;
  const started = new Promise<void>((resolve) => { arrived = resolve; });
  const fetch = mock.method(globalThis, 'fetch', async () => {
    calls += 1; arrived(); return new Response(new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode('{')); } }), { headers: { 'Content-Type': 'application/json' } });
  });
  try {
    const abort = new AbortController(), pending = checkVideo(reference, credentials, abort.signal);
    await started; abort.abort(); await assert.rejects(pending, (error: unknown) => error instanceof Error && error.name === 'AbortError'); assert.equal(calls, 1);
  } finally { fetch.mock.restore(); }
});

test('pre-cancelled video submit, status, and output operations never send credentials', async () => {
  let calls = 0;
  const fetch = mock.method(globalThis, 'fetch', async () => { calls += 1; return Response.json({}); });
  try {
    const abort = new AbortController(); abort.abort();
    await assert.rejects(submitVideo(input, credentials, abort.signal), { name: 'AbortError' });
    await assert.rejects(checkVideo(reference, credentials, abort.signal), { name: 'AbortError' });
    await assert.rejects(retrieveVideo(reference, credentials, abort.signal), { name: 'AbortError' });
    assert.equal(calls, 0);
  } finally { fetch.mock.restore(); }
});
