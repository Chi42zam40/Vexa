import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { createApp } from '../server/app.js';
import type { ProviderFetch } from '../server/providers/types.js';
import { findImageRatio, imageModels, MAX_IMAGE_BYTES } from '../shared/image-models.js';
import { rasterImage } from '../server/image/media.js';

// All credentials, accounts, jobs, and URLs in this suite are fake. fetch is always injected.
const key = 'image-test-key-not-a-real-credential';
const accountId = 'a'.repeat(32);
const png = await readFile(new URL('./fixtures/image.png', import.meta.url));
const inline = `data:image/png;base64,${png.toString('base64')}`;
const outputUrl = 'https://replicate.delivery/test-only/output.png';
const payload = { provider: 'fal', model: 'fal-ai/flux/schnell', prompt: 'A private test prompt.', aspectRatio: '1:1', credentials: { apiKey: key } };
const falOutput = () => Response.json({ images: [{ url: inline }], has_nsfw_concepts: [false] });
const imageResponse = () => new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });

for (const model of imageModels) {
  test(`${model.provider}/${model.name}: all configured ratios use the documented model-specific payload`, async () => {
    let creates = 0, reads = 0;
    const fetch: ProviderFetch = async (url, init) => {
      const headers = new Headers(init?.headers);
      assert.equal(init?.redirect, 'error'); assert.equal(init?.cache, 'no-store'); assert.equal(init?.credentials, 'omit');
      assert.equal(headers.get('Cookie'), null); assert.equal(headers.get('X-Custom-Secret'), null);
      if (String(url) === outputUrl) {
        reads += 1; assert.equal(init?.method, 'GET'); assert.equal(headers.get('Authorization'), null);
        return imageResponse();
      }
      creates += 1; assert.equal(init?.method, 'POST');
      const body = JSON.parse(String(init?.body));
      const ratio = findImageRatio(model.ratios[creates - 1])!;
      assert.equal(headers.get('Authorization'), `${model.provider === 'fal' ? 'Key' : 'Bearer'} ${key}`);
      if (model.provider === 'fal') {
        assert.equal(String(url), `https://fal.run/${model.id}`);
        assert.deepEqual(body, { prompt: payload.prompt, image_size: { width: ratio.width, height: ratio.height }, num_inference_steps: model.steps, num_images: 1, output_format: 'png', enable_safety_checker: true, sync_mode: true });
        assert.equal(headers.get('X-Fal-Store-IO'), '0'); assert.equal(headers.get('X-Fal-No-Retry'), '1');
        return falOutput();
      }
      if (model.provider === 'replicate') {
        assert.equal(String(url), `https://api.replicate.com/v1/models/${model.id}/predictions`);
        assert.equal(headers.get('Prefer'), 'wait=10'); assert.equal(headers.get('Cancel-After'), '110s');
        assert.deepEqual(body, { input: { prompt: payload.prompt, aspect_ratio: ratio.value, num_outputs: 1, num_inference_steps: model.steps, output_format: 'png', disable_safety_checker: false } });
        return Response.json({ id: 'fake-prediction', status: 'processing', output: [outputUrl], error: null });
      }
      assert.equal(String(url), `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model.id}`);
      assert.deepEqual(body, model.sizing === 'fixed' ? { prompt: payload.prompt, steps: model.steps } : { prompt: payload.prompt, width: ratio.width, height: ratio.height, num_steps: model.steps });
      return Response.json({ success: true, errors: [], result: { image: png.toString('base64') } });
    };
    const app = createApp({ imageGeneration: { fetch } });
    for (const ratio of model.ratios) {
      const response = await request(app).post('/api/generate/image').set('Cookie', 'private-test-cookie').set('X-Custom-Secret', key).send({ ...payload, provider: model.provider, model: model.id, aspectRatio: ratio, credentials: model.provider === 'cloudflare' ? { apiKey: key, accountId } : { apiKey: key } }).expect(200);
      assert.deepEqual(response.body, png);
      assert.match(response.headers['content-type'], /^image\/png/);
      assert.match(response.headers['content-disposition'], /attachment; filename="vexa-/);
      assert.equal(response.headers['cache-control'], 'no-store'); assert.equal(response.headers['surrogate-control'], 'no-store');
      assert.equal(response.headers['access-control-allow-origin'], undefined);
    }
    assert.equal(creates, model.ratios.length); assert.equal(reads, model.provider === 'replicate' ? model.ratios.length : 0);
  });
}

test('all accepted raster types have real metadata and compressed dimensions are bounded', async () => {
  for (const [extension, mime] of [['png', 'image/png'], ['jpg', 'image/jpeg'], ['webp', 'image/webp']] as const) {
    const bytes = await readFile(new URL(`./fixtures/image.${extension}`, import.meta.url));
    assert.equal(rasterImage(bytes).mime, mime);
  }
  const oversized = Buffer.from(png);
  oversized.writeUInt32BE(8193, 16);
  assert.throws(() => rasterImage(oversized), { code: 'INVALID_IMAGE' });
});

test('provider/model/ratio/credential validation and extra fields never result in upstream work', async () => {
  let calls = 0;
  const app = createApp({ imageGeneration: { fetch: async () => { calls += 1; return falOutput(); } } });
  const cases = [
    { ...payload, provider: '__proto__' }, { ...payload, provider: 'constructor' },
    { ...payload, model: 'black-forest-labs/flux-schnell' }, { ...payload, model: 'https://evil.example/run' },
    { ...payload, model: 'fal-ai/flux/schnell/../dev' }, { ...payload, aspectRatio: '9:16' },
    { ...payload, provider: 'cloudflare', model: '@cf/black-forest-labs/flux-1-schnell', aspectRatio: '16:9', credentials: { apiKey: key, accountId } },
    { ...payload, provider: 'cloudflare', model: '@cf/black-forest-labs/flux-1-schnell', credentials: { apiKey: key, accountId: '../other-account' } },
    { ...payload, credentials: {} }, { ...payload, credentials: { apiKey: 'Bearer invalid' } },
    { ...payload, credentials: { apiKey: key, accountId } }, { ...payload, credentials: { apiKey: key, target: outputUrl } },
    { ...payload, count: 4 }, { ...payload, url: outputUrl }, { ...payload, webhook: 'https://evil.example' }, { ...payload, prompt: 'x'.repeat(2001) },
  ];
  for (const body of cases) {
    const response = await request(app).post('/api/generate/image').send(body);
    assert.ok([400, 401].includes(response.status), `${response.status}: ${JSON.stringify(response.body)}`);
    assert.ok(!JSON.stringify(response.body).includes(key));
  }
  await request(app).post('/api/generate/image?apiKey=fake-do-not-put-keys-in-urls').send(payload).expect(400);
  await request(app).get('/api/generate/image').expect(404);
  assert.equal(calls, 0);
});

for (const [provider, status, body, code, expectedStatus] of [
  ['fal', 401, { detail: key }, 'INVALID_KEY', 401],
  ['fal', 403, { detail: `User is locked. Reason: Exhausted balance. ${key}` }, 'INSUFFICIENT_BALANCE', 402],
  ['fal', 403, { detail: 'User is locked. Reason: TOP_UP.' }, 'INSUFFICIENT_BALANCE', 402],
  ['fal', 403, { detail: 'User is locked. Reason: Admin lock.' }, 'PROVIDER_FORBIDDEN', 403],
  ['fal', 429, { type: 'concurrent_requests_limit', detail: key }, 'PROVIDER_RATE_LIMITED', 429],
  ['fal', 422, { detail: [{ type: 'content_policy_violation', input: key }] }, 'CONTENT_BLOCKED', 422],
  ['replicate', 402, { detail: key }, 'INSUFFICIENT_BALANCE', 402],
  ['replicate', 429, { detail: `Rate limit reduced while you have less than $10 credit. ${key}` }, 'PROVIDER_RATE_LIMITED', 429],
  ['replicate', 403, { detail: key }, 'PROVIDER_FORBIDDEN', 403],
  ['replicate', 404, { detail: key }, 'MODEL_UNAVAILABLE', 502],
  ['replicate', 422, { detail: key }, 'INPUT_REJECTED', 422],
  ['replicate', 504, { detail: key }, 'GENERATION_TIMEOUT', 504],
  ['replicate', 500, { detail: key }, 'PROVIDER_UNAVAILABLE', 502],
  ['cloudflare', 429, { success: false, errors: [{ code: 3036, message: key }] }, 'QUOTA_EXCEEDED', 429],
  ['cloudflare', 429, { success: false, errors: [{ code: 4006, message: key }] }, 'QUOTA_EXCEEDED', 429],
  ['cloudflare', 403, { success: false, errors: [{ code: 5035, message: key }] }, 'PAID_PLAN_REQUIRED', 403],
  ['cloudflare', 401, { success: false, errors: [{ code: 10000, message: key }] }, 'PROVIDER_FORBIDDEN', 403],
  ['cloudflare', 403, { success: false, errors: [{ code: 9109, message: key }] }, 'INVALID_KEY', 401],
  ['cloudflare', 429, { success: false, errors: [{ code: 3040, message: key }] }, 'PROVIDER_RATE_LIMITED', 429],
  ['cloudflare', 200, { success: false, errors: [{ code: 3036, message: key }] }, 'QUOTA_EXCEEDED', 429],
] as const) {
  test(`${provider} ${status}: ${code} stays distinct, sanitized, and never retried`, async () => {
    let calls = 0;
    const app = createApp({ imageGeneration: { fetch: async () => {
      calls += 1; return Response.json(body, { status, headers: { 'Retry-After': '30', 'Set-Cookie': key, 'X-Provider-Secret': key, Location: `https://evil.example/${key}` } });
    } } });
    const response = await request(app).post('/api/generate/image').send({ ...payload, provider, model: imageModels.find((entry) => entry.provider === provider)!.id, credentials: provider === 'cloudflare' ? { apiKey: key, accountId } : { apiKey: key } }).expect(expectedStatus);
    assert.equal(response.body.error.code, code); assert.equal(calls, 1);
    assert.ok(!JSON.stringify(response.body).includes(key));
    assert.equal(response.headers['set-cookie'], undefined); assert.equal(response.headers.location, undefined); assert.equal(response.headers['x-provider-secret'], undefined);
    if (code === 'PROVIDER_RATE_LIMITED') assert.equal(response.headers['retry-after'], '30');
  });
}

test('Replicate polls the existing ID after sync returns early; no duplicate POST or untrusted status URL', async () => {
  const seen: string[] = [];
  const app = createApp({ imageGeneration: { pollIntervalMs: 0, fetch: async (url, init) => {
    seen.push(`${init?.method} ${url}`);
    if (String(url) === outputUrl) { assert.equal(new Headers(init?.headers).get('Authorization'), null); return imageResponse(); }
    if (seen.length === 1) return Response.json({ id: 'fake-job', status: 'starting', output: null, urls: { get: 'https://evil.example/steal' } });
    if (seen.length === 2) return Response.json({ id: 'fake-job', status: 'processing', output: null });
    return Response.json({ id: 'fake-job', status: 'succeeded', output: [outputUrl] });
  } } });
  const response = await request(app).post('/api/generate/image').send({ ...payload, provider: 'replicate', model: 'black-forest-labs/flux-dev' }).expect(200);
  assert.deepEqual(response.body, png);
  assert.deepEqual(seen, ['POST https://api.replicate.com/v1/models/black-forest-labs/flux-dev/predictions', 'GET https://api.replicate.com/v1/predictions/fake-job', 'GET https://api.replicate.com/v1/predictions/fake-job', `GET ${outputUrl}`]);
});

test('failed, canceled, incomplete, mismatched, and malformed predictions are never presented as completed images', async () => {
  for (const prediction of [
    { id: 'fake', status: 'failed', error: key }, { id: 'fake', status: 'canceled' }, { id: 'fake', status: 'aborted' },
    { id: 'fake', status: 'succeeded', output: null }, { id: 'fake', status: 'succeeded', output: [] },
    { id: 'fake', status: 'unknown', output: [outputUrl] }, { id: '../account', status: 'starting' },
    { status: 'succeeded', output: [outputUrl] }, { id: 'fake', model: 'wrong/model', status: 'succeeded', output: [outputUrl] },
    { id: 'fake', status: 'succeeded', data_removed: true, output: [outputUrl] },
  ]) {
    let calls = 0;
    const app = createApp({ imageGeneration: { fetch: async () => { calls += 1; return Response.json(prediction); } } });
    const response = await request(app).post('/api/generate/image').send({ ...payload, provider: 'replicate', model: 'black-forest-labs/flux-schnell' });
    assert.ok(response.status >= 400); assert.equal(calls, 1); assert.ok(!JSON.stringify(response.body).includes(key));
  }
});

test('media URLs are allowlisted, raster-only, and never an arbitrary-URL proxy', async () => {
  for (const url of ['http://replicate.delivery/file.png', 'https://replicate.delivery.evil.example/file.png', 'https://127.0.0.1/file.png', 'https://replicate.delivery:444/file.png', 'https://user:password@replicate.delivery/file.png', 'https://replicate.delivery/file.png#hash', 'https://evil.example/file.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:text/html;base64,PGgxPg==']) {
    let calls = 0;
    const app = createApp({ imageGeneration: { fetch: async () => { calls += 1; return Response.json({ id: 'fake', status: 'succeeded', output: [url] }); } } });
    const response = await request(app).post('/api/generate/image').send({ ...payload, provider: 'replicate', model: 'black-forest-labs/flux-schnell' }).expect(502);
    assert.equal(response.body.error.code, 'INVALID_IMAGE'); assert.equal(calls, 1);
  }
});

test('fal CDN fallback has no Authorization; CDN redirects, HTML, and wrong MIME/signature fail closed', async () => {
  for (const [media, expected] of [[imageResponse(), 200], [new Response('', { status: 302, headers: { Location: 'https://evil.example' } }), 502], [new Response('<html>not an image</html>', { headers: { 'Content-Type': 'image/png' } }), 502], [new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/jpeg' } }), 502]] as const) {
    let calls = 0;
    const app = createApp({ imageGeneration: { fetch: async (url, init) => {
      calls += 1;
      if (calls === 1) return Response.json({ images: [{ url: 'https://v3b.fal.media/files/test-only.png' }] });
      assert.equal(String(url), 'https://v3b.fal.media/files/test-only.png'); assert.equal(new Headers(init?.headers).get('Authorization'), null);
      assert.equal(init?.redirect, 'error'); return media;
    } } });
    const response = await request(app).post('/api/generate/image').send(payload);
    assert.equal(response.status, expected);
    assert.equal(calls, 2);
  }
});

test('malformed JSON, false Cloudflare envelopes, invalid inline images, and flagged fal images fail closed', async () => {
  for (const [provider, upstream] of [
    ['fal', new Response('<html>login</html>', { headers: { 'Content-Type': 'text/html' } })],
    ['fal', new Response('{broken', { headers: { 'Content-Type': 'application/json' } })],
    ['fal', Response.json({ images: [{ url: inline }], has_nsfw_concepts: [true] })],
    ['fal', Response.json({ images: [{ url: 'data:image/png;base64,broken' }] })],
    ['cloudflare', Response.json({ success: true, errors: [], result: { image: 'not-base64' } })],
    ['cloudflare', Response.json({ success: true, result: { image: png.toString('base64') } })],
    ['cloudflare', Response.json({ success: false, errors: [], result: { image: png.toString('base64') } })],
  ] as [string, Response][]) {
    const app = createApp({ imageGeneration: { fetch: async () => upstream } });
    const response = await request(app).post('/api/generate/image').send({ ...payload, provider, model: imageModels.find((entry) => entry.provider === provider)!.id, credentials: provider === 'cloudflare' ? { apiKey: key, accountId } : { apiKey: key } });
    assert.ok(response.status >= 400);
  }
});

test('binary output and upstream JSON bodies are bounded even without Content-Length', async () => {
  const huge = Buffer.alloc(MAX_IMAGE_BYTES + 1, 1);
  const cases: ProviderFetch[] = [
    async () => new Response(JSON.stringify({ padding: 'x'.repeat(14 * 1024 * 1024 + 1) }), { headers: { 'Content-Type': 'application/json' } }),
    async (url) => String(url).startsWith('https://fal.media/') ? new Response(new Uint8Array(huge), { headers: { 'Content-Type': 'image/png' } }) : Response.json({ images: [{ url: 'https://fal.media/test-only/large.png' }] }),
  ];
  for (const fetch of cases) {
    const app = createApp({ imageGeneration: { fetch } });
    await request(app).post('/api/generate/image').send(payload).expect(502);
  }
});

test('whole-operation deadline covers stalled fetch, JSON body, media body, and polling', async () => {
  const fetchers: ProviderFetch[] = [
    async () => new Promise<Response>(() => {}),
    async () => new Response(new ReadableStream<Uint8Array>(), { headers: { 'Content-Type': 'application/json' } }),
    async (url) => String(url).startsWith('https://fal.media/') ? new Response(new ReadableStream<Uint8Array>(), { headers: { 'Content-Type': 'image/png' } }) : Response.json({ images: [{ url: 'https://fal.media/test-only/stalled.png' }] }),
  ];
  for (const fetch of fetchers) {
    const app = createApp({ imageGeneration: { fetch, timeoutMs: 20 } });
    const response = await request(app).post('/api/generate/image').send(payload).expect(504);
    assert.equal(response.body.error.code, 'GENERATION_TIMEOUT');
  }
  const app = createApp({ imageGeneration: { timeoutMs: 20, pollIntervalMs: 1, fetch: async () => Response.json({ id: 'fake', status: 'processing', output: null }) } });
  await request(app).post('/api/generate/image').send({ ...payload, provider: 'replicate', model: 'black-forest-labs/flux-schnell' }).expect(504);
});

test('credentials are request-scoped, not reused, echoed, logged, or saved by the generation backend', async () => {
  const seen: (string | null)[] = [], logs: unknown[][] = [];
  const original = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  for (const method of ['log', 'info', 'warn', 'error'] as const) console[method] = (...args: unknown[]) => { logs.push(args); };
  try {
    const app = createApp({ imageGeneration: { fetch: async (_url, init) => { seen.push(new Headers(init?.headers).get('Authorization')); throw new Error(`${key} ${accountId} ${payload.prompt}`); } } });
    for (const secret of [key, 'different-fake-key']) {
      const response = await request(app).post('/api/generate/image').send({ ...payload, credentials: { apiKey: secret } }).expect(502);
      assert.ok(!JSON.stringify(response.body).includes(secret)); assert.ok(!JSON.stringify(response.body).includes(payload.prompt));
    }
    await request(app).post('/api/generate/image').send({ ...payload, credentials: undefined }).expect(400);
    assert.deepEqual(seen, [`Key ${key}`, 'Key different-fake-key']); assert.deepEqual(logs, []);
  } finally { Object.assign(console, original); }
});

test('generation rate and concurrent-work limits contain no key registry', async () => {
  const limited = createApp({ imageGeneration: { maxRequestsPerMinute: 1, fetch: async () => falOutput() } });
  await request(limited).post('/api/generate/image').send(payload).expect(200);
  const response = await request(limited).post('/api/generate/image').send(payload).expect(429);
  assert.equal(response.body.error.code, 'GENERATION_RATE_LIMITED'); assert.equal(response.headers['retry-after'], '60');
  let release!: () => void, started!: () => void;
  const arrived = new Promise<void>((resolve) => { started = resolve; }), gate = new Promise<void>((resolve) => { release = resolve; });
  const concurrent = createApp({ imageGeneration: { maxConcurrent: 1, fetch: async () => { started(); await gate; return falOutput(); } } });
  const first = request(concurrent).post('/api/generate/image').send(payload).expect(200).then((value) => value);
  await arrived;
  await request(concurrent).post('/api/generate/image').send(payload).expect(429);
  release(); await first;
});

test('disconnecting the browser aborts upstream work and releases the concurrency slot', async () => {
  let started!: () => void, aborted!: () => void, calls = 0;
  const arrived = new Promise<void>((resolve) => { started = resolve; }), canceled = new Promise<void>((resolve) => { aborted = resolve; });
  const app = createApp({ imageGeneration: { maxConcurrent: 1, fetch: async (_url, init) => {
    calls += 1;
    if (calls > 1) return falOutput();
    started();
    return new Promise<Response>((_resolve, reject) => { init?.signal?.addEventListener('abort', () => { aborted(); reject(new Error('test cancellation')); }, { once: true }); });
  } } });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  try {
    const controller = new AbortController();
    const pending = fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/generate/image`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: controller.signal });
    const failed = assert.rejects(pending);
    await arrived; controller.abort(); await failed; await canceled;
    await request(app).post('/api/generate/image').send(payload).expect(200);
  } finally { await new Promise<void>((resolve) => server.close(() => resolve())); }
});
