import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import request from 'supertest';
import { createApp } from '../server/app.js';
import { validateMp4, validateStartingImage } from '../server/video/media.js';
import { MAX_START_IMAGE_BYTES, MAX_VIDEO_BYTES, videoModels, type VideoModel } from '../shared/video-models.js';
import type { ProviderFetch } from '../server/providers/types.js';

const key = 'video-test-key-intentionally-not-real';
const image = await readFile(new URL('./fixtures/start-image.png', import.meta.url));
const video = await readFile(new URL('./fixtures/video.mp4', import.meta.url));
const startingImage = `data:image/png;base64,${image.toString('base64')}`;
const jobId = 'fake-video-job-123';
const input = { provider: 'fal', model: videoModels[0].id, prompt: 'A private video test prompt.', duration: 5, aspectRatio: '16:9', credentials: { apiKey: key } };
const reference = { provider: input.provider, model: input.model, jobId, credentials: { apiKey: key } };
const mediaUrl = (provider: string) => provider === 'fal' ? 'https://v3b.fal.media/files/test-only/video.mp4' : 'https://replicate.delivery/test-only/video.mp4';
function prediction(model: VideoModel, status = 'starting', extra: Record<string, unknown> = {}) {
  return model.provider === 'fal' ? { request_id: jobId, status: { starting: 'IN_QUEUE', processing: 'IN_PROGRESS', succeeded: 'COMPLETED' }[status] ?? status, ...extra }
    : { id: jobId, model: model.id, status, output: status === 'succeeded' ? mediaUrl(model.provider) : null, ...extra };
}
const mediaResponse = () => new Response(new Uint8Array(video), { headers: { 'Content-Type': 'video/mp4' } });

for (const model of videoModels) {
  test(`${model.provider}/${model.name}: one async create uses every configured duration and the correct text/image schema`, async () => {
    let calls = 0;
    for (const hasImage of [false, true]) for (const duration of model.durations) {
      const app = createApp({ videoGeneration: { fetch: async (url, init) => {
        calls += 1;
        assert.equal(init?.method, 'POST'); assert.equal(init?.redirect, 'error'); assert.equal(init?.cache, 'no-store'); assert.equal(init?.credentials, 'omit');
        const headers = new Headers(init?.headers), body = JSON.parse(String(init?.body));
        assert.equal(headers.get('Authorization'), `${model.provider === 'fal' ? 'Key' : 'Bearer'} ${key}`);
        assert.equal(headers.get('Cookie'), null); assert.equal(headers.get('X-Private'), null);
        if (model.provider === 'fal') {
          assert.equal(String(url), `https://queue.fal.run/${hasImage ? model.imageEndpoint : model.textEndpoint}`);
          assert.equal(headers.get('X-Fal-No-Retry'), '1'); assert.equal(headers.get('X-Fal-Store-IO'), '0');
          assert.deepEqual(body, { ...model.defaults, prompt: input.prompt, duration: String(duration), ...(hasImage ? { [model.imageField]: startingImage } : { aspect_ratio: '9:16' }) });
        } else {
          assert.equal(String(url), `https://api.replicate.com/v1/models/${model.id}/predictions`);
          assert.equal(headers.get('Prefer'), null); assert.equal(headers.get('Cancel-After'), '1800s');
          assert.deepEqual(body, { input: { ...model.defaults, prompt: input.prompt, duration, ...(hasImage ? { start_image: startingImage } : { aspect_ratio: '9:16' }) } });
        }
        return Response.json(prediction(model, 'starting', { input: { secret: key, startingImage }, logs: key, status_url: `https://evil.example/${key}` }));
      } } });
      const response = await request(app).post('/api/generate/video').set('Cookie', key).set('X-Private', key).send({ ...input, provider: model.provider, model: model.id, duration, aspectRatio: hasImage ? 'source' : '9:16', ...(hasImage ? { startingImage } : {}) }).expect(202);
      assert.deepEqual(response.body, { job: { id: jobId, status: 'queued' } });
      assert.equal(response.headers['cache-control'], 'no-store'); assert.equal(response.headers['surrogate-control'], 'no-store');
      assert.equal(response.headers['access-control-allow-origin'], undefined);
    }
    assert.equal(calls, model.durations.length * 2);
  });
}

test('video providers/models, duration, geometry, inline-image shape, query strings, and unexpected fields fail before upstream work', async () => {
  let calls = 0;
  const app = createApp({ videoGeneration: { fetch: async () => { calls += 1; throw new Error('Must not run'); } } });
  const cases = [
    { ...input, provider: 'cloudflare' }, { ...input, provider: '__proto__' }, { ...input, provider: 'constructor' },
    { ...input, model: 'fal-ai/flux/schnell' }, { ...input, model: videoModels[2].id }, { ...input, model: 'https://evil.example' },
    { ...input, prompt: '' }, { ...input, prompt: 'x'.repeat(2001) }, { ...input, prompt: 1 },
    { ...input, duration: 3 }, { ...input, duration: '5' }, { ...input, duration: 30 },
    { ...input, aspectRatio: '4:5' }, { ...input, aspectRatio: 'source' }, { ...input, startingImage, aspectRatio: '16:9' },
    { ...input, startingImage: '' }, { ...input, startingImage: null }, { ...input, startingImage: 'https://evil.example/photo.png', aspectRatio: 'source' },
    { ...input, credentials: {} }, { ...input, credentials: { apiKey: 'Bearer bad-key' } }, { ...input, credentials: { apiKey: key, accountId: 'a'.repeat(32) } },
    { ...input, webhook: 'https://evil.example' }, { ...input, count: 2 }, { ...input, quality: 'high' }, { ...input, url: mediaUrl('fal') },
  ];
  for (const body of cases) {
    const response = await request(app).post('/api/generate/video').send(body);
    assert.ok([400, 401].includes(response.status), `${response.status}: ${JSON.stringify(response.body)}`);
    assert.ok(!JSON.stringify(response.body).includes(key));
  }
  await request(app).post('/api/generate/video?apiKey=fake-only').send(input).expect(400);
  for (const path of ['/api/generate/video/status', '/api/generate/video/output']) {
    for (const body of [{ ...reference, jobId: '../account' }, { ...reference, jobId: 'https://evil.example' }, { ...reference, startingImage }, { ...reference, prompt: input.prompt }, { ...reference, credentials: undefined }]) await request(app).post(path).send(body).expect(400);
    await request(app).post(`${path}?apiKey=fake-only`).send(reference).expect(400);
    await request(app).get(path).expect(404);
  }
  await request(app).post('/api/generate/video').type('text').send('not-json').expect(415);
  await request(app).post('/api/generate/video').set('Content-Type', 'application/json').send('{broken').expect(400);
  await request(app).post('/api/generate/video').set('Sec-Fetch-Site', 'cross-site').send(input).expect(403);
  assert.equal(calls, 0);
});

test('only the submit route permits a bounded inline image, while other JSON limits remain 16 KiB', async () => {
  const app = createApp({ videoGeneration: { fetch: async () => Response.json({ request_id: jobId }) } });
  // A valid PNG with ignorable trailing bytes exercises the larger transport limit without a large fixture.
  const largeImage = `data:image/png;base64,${Buffer.concat([image, Buffer.alloc(20_000)]).toString('base64')}`;
  await request(app).post('/api/generate/video').send({ ...input, startingImage: largeImage, aspectRatio: 'source' }).expect(202);
  await request(app).post('/api/generate/video').send({ ...input, startingImage: 'x'.repeat(1500 * 1024) }).expect(413);
  for (const path of ['/api/generate/video/status', '/api/generate/video/output', '/api/generate/image', '/api/providers/fal/test']) await request(app).post(path).send({ padding: 'x'.repeat(20_000) }).expect(413);
});

test('starting images require passive raster signatures and provider-compatible bounds', async () => {
  assert.equal(validateStartingImage(startingImage), startingImage);
  const small = await readFile(new URL('./fixtures/image.png', import.meta.url));
  const wide = Buffer.from(image); wide.writeUInt32BE(4097, 16);
  for (const value of [`data:image/png;base64,${small.toString('base64')}`, `data:image/png;base64,${wide.toString('base64')}`, 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/jpeg;base64,PGh0bWw+', `data:image/png;base64,${Buffer.alloc(MAX_START_IMAGE_BYTES + 1).toString('base64')}`, startingImage.replace('image/png', 'image/jpeg')]) assert.throws(() => validateStartingImage(value), { code: 'INVALID_START_IMAGE' });
});

for (const model of [videoModels[0], videoModels[2]]) {
  test(`${model.provider}: status polls only the original fixed job URL and sanitizes every lifecycle state`, async () => {
    const states = model.provider === 'fal' ? ['starting', 'processing', 'succeeded'] : ['starting', 'processing', 'succeeded', 'failed', 'canceled'];
    for (const [index, status] of states.entries()) {
      let calls = 0;
      const app = createApp({ videoGeneration: { fetch: async (url, init) => {
        calls += 1; assert.equal(init?.method, 'GET');
        assert.equal(String(url), model.provider === 'fal' ? `https://queue.fal.run/fal-ai/kling-video/requests/${jobId}/status` : `https://api.replicate.com/v1/predictions/${jobId}`);
        assert.equal(new Headers(init?.headers).get('Authorization'), `${model.provider === 'fal' ? 'Key' : 'Bearer'} ${key}`);
        return Response.json(prediction(model, status, { queue_position: 3, logs: key, urls: { get: `https://evil.example/${key}` }, input: { prompt: key } }));
      } } });
      const response = await request(app).post('/api/generate/video/status').send({ ...reference, provider: model.provider, model: model.id }).expect(200);
      assert.equal(response.body.job.id, jobId); assert.equal(response.body.job.status, ['queued', 'processing', 'succeeded', 'failed', 'canceled'][index]);
      assert.ok(!JSON.stringify(response.body).includes(key)); assert.equal(calls, 1);
      if (model.provider === 'fal' && status === 'starting') assert.equal(response.body.job.queuePosition, 3);
    }
  });
  test(`${model.provider}: output retrieves the existing completed job, then credential-free MP4 bytes`, async () => {
    const seen: string[] = [];
    const app = createApp({ videoGeneration: { fetch: async (url, init) => {
      seen.push(`${init?.method} ${url}`);
      assert.equal(init?.method, 'GET'); assert.equal(init?.redirect, 'error'); assert.equal(init?.credentials, 'omit');
      const headers = new Headers(init?.headers);
      if (String(url) === mediaUrl(model.provider)) {
        assert.equal(headers.get('Authorization'), null); assert.equal(headers.get('Cookie'), null); assert.equal(headers.get('Referer'), null); assert.equal(headers.get('X-Private'), null);
        return mediaResponse();
      }
      assert.equal(headers.get('Authorization'), `${model.provider === 'fal' ? 'Key' : 'Bearer'} ${key}`);
      return model.provider === 'fal' && !String(url).endsWith('/status') ? Response.json({ video: { url: mediaUrl(model.provider) }, prompt: key }) : Response.json(prediction(model, 'succeeded'));
    } } });
    const response = await request(app).post('/api/generate/video/output').set('Cookie', key).set('X-Private', key).send({ ...reference, provider: model.provider, model: model.id }).expect(200);
    assert.deepEqual(response.body, video); assert.equal(response.headers['content-type'], 'video/mp4');
    assert.match(response.headers['content-disposition'], /attachment; filename="vexa-.*-video\.mp4"/); assert.equal(response.headers['cache-control'], 'no-store');
    assert.deepEqual(seen, model.provider === 'fal' ? [`GET https://queue.fal.run/fal-ai/kling-video/requests/${jobId}/status`, `GET https://queue.fal.run/fal-ai/kling-video/requests/${jobId}`, `GET ${mediaUrl('fal')}`] : [`GET https://api.replicate.com/v1/predictions/${jobId}`, `GET ${mediaUrl('replicate')}`]);
  });
}

test('failed/canceled/not-ready predictions and fal COMPLETED errors never become downloadable results', async () => {
  for (const [provider, state, code] of [['replicate', 'failed', 'JOB_FAILED'], ['replicate', 'canceled', 'JOB_CANCELED'], ['replicate', 'processing', 'JOB_NOT_READY'], ['fal', 'processing', 'JOB_NOT_READY']] as const) {
    const model = videoModels.find((entry) => entry.provider === provider)!;
    let calls = 0;
    const app = createApp({ videoGeneration: { fetch: async () => { calls += 1; return Response.json(prediction(model, state, { logs: key })); } } });
    const response = await request(app).post('/api/generate/video/output').send({ ...reference, provider, model: model.id });
    assert.equal(response.body.error.code, code); assert.equal(calls, 1);
  }
  const app = createApp({ videoGeneration: { fetch: async () => Response.json({ status: 'COMPLETED', request_id: jobId, error: key, error_type: 'internal_error' }) } });
  const response = await request(app).post('/api/generate/video/status').send(reference).expect(200);
  assert.deepEqual(response.body, { job: { id: jobId, status: 'failed' } });
});

test('mismatched IDs/models, unknown states, malformed JSON, HTML, and removed outputs fail closed', async () => {
  const model = videoModels[2];
  for (const data of [[], { id: '../other', status: 'starting' }, { id: 'wrong-id', status: 'processing' }, { id: jobId, status: 'constructor' }, { id: jobId, model: 'other/model', status: 'succeeded' }, { id: jobId, status: 'succeeded', data_removed: true }, { status: 'starting' }]) {
    const app = createApp({ videoGeneration: { fetch: async () => Response.json(data) } });
    await request(app).post('/api/generate/video/status').send({ ...reference, provider: model.provider, model: model.id }).expect(502);
  }
  for (const upstream of [new Response('html', { headers: { 'Content-Type': 'text/html' } }), new Response('{broken', { headers: { 'Content-Type': 'application/json' } }), Response.json({ status: 'IN_PROGRESS', request_id: 'different-job' })]) {
    const app = createApp({ videoGeneration: { fetch: async () => upstream } });
    await request(app).post('/api/generate/video/status').send(reference).expect(502);
  }
});

for (const [provider, status, body, code, expected] of [
  ['fal', 401, { detail: key }, 'INVALID_KEY', 401],
  ['fal', 403, { detail: 'User locked. Reason: Exhausted balance.' }, 'INSUFFICIENT_BALANCE', 402],
  ['fal', 403, { detail: 'User locked. Reason: Admin lock.' }, 'PROVIDER_FORBIDDEN', 403],
  ['fal', 429, { detail: key }, 'PROVIDER_RATE_LIMITED', 429],
  ['fal', 422, { detail: [{ type: 'content_policy_violation', input: key }] }, 'CONTENT_BLOCKED', 422],
  ['replicate', 402, { detail: key }, 'INSUFFICIENT_BALANCE', 402],
  ['replicate', 429, { detail: `Reduced limit due to low credit: ${key}` }, 'PROVIDER_RATE_LIMITED', 429],
  ['replicate', 500, { detail: key }, 'PROVIDER_UNAVAILABLE', 502],
  ['replicate', 504, { detail: key }, 'REQUEST_TIMEOUT', 504],
] as const) {
  test(`video ${provider}/${status} is a sanitized, distinct ${code} with no resubmission`, async () => {
    let calls = 0;
    const model = videoModels.find((entry) => entry.provider === provider)!;
    const app = createApp({ videoGeneration: { fetch: async () => { calls += 1; return Response.json(body, { status, headers: { 'Retry-After': '30', 'Set-Cookie': key, Location: `https://evil.example/${key}` } }); } } });
    const response = await request(app).post('/api/generate/video').send({ ...input, provider, model: model.id }).expect(expected);
    assert.equal(response.body.error.code, code); assert.ok(!JSON.stringify(response.body).includes(key)); assert.equal(calls, 1);
    assert.equal(response.headers['set-cookie'], undefined); assert.equal(response.headers.location, undefined);
    if (code === 'PROVIDER_RATE_LIMITED') assert.equal(response.headers['retry-after'], '30');
  });
}

test('video media never permits arbitrary hosts, URL auth, redirects, HTML, or other file types', async () => {
  for (const url of ['http://fal.media/test.mp4', 'https://fal.media.evil.example/test.mp4', 'https://127.0.0.1/test.mp4', 'https://user:password@fal.media/test.mp4', 'https://fal.media:444/test.mp4', 'https://fal.media/test.mp4#fragment', 'https://storage.googleapis.com/other-bucket/movie.mp4', 'data:video/mp4;base64,AAAA']) {
    let calls = 0;
    const app = createApp({ videoGeneration: { fetch: async (upstream) => { calls += 1; return String(upstream).endsWith('/status') ? Response.json({ status: 'COMPLETED' }) : Response.json({ video: { url } }); } } });
    await request(app).post('/api/generate/video/output').send(reference).expect(502); assert.equal(calls, 2);
  }
  for (const media of [new Response('', { status: 302, headers: { Location: 'https://evil.example' } }), new Response('<html>no</html>', { headers: { 'Content-Type': 'video/mp4' } }), new Response(new Uint8Array(video), { headers: { 'Content-Type': 'text/html' } }), new Response('oversized', { headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(MAX_VIDEO_BYTES + 1) } })]) {
    const app = createApp({ videoGeneration: { fetch: async (url) => String(url) === mediaUrl('fal') ? media : String(url).endsWith('/status') ? Response.json({ status: 'COMPLETED' }) : Response.json({ video: { url: mediaUrl('fal') } }) } });
    await request(app).post('/api/generate/video/output').send(reference).expect(502);
  }
  assert.deepEqual(validateMp4(video), video);
  for (const bytes of [Buffer.from('not an MP4'), video.subarray(0, 32), Buffer.from('0000ftypavif0000'), Buffer.concat([video, Buffer.from('garbage')])]) assert.throws(() => validateMp4(bytes), { code: 'INVALID_VIDEO' });
});

test('video deadlines bound fetch, stalled JSON bodies, and output retrieval, releasing the slot', async () => {
  const stalled = () => new Promise<Response>(() => {});
  const body = () => new Response(new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new TextEncoder().encode('{')); } }), { headers: { 'Content-Type': 'application/json' } });
  for (const fetch of [stalled, async () => body()]) {
    const app = createApp({ videoGeneration: { fetch, timeoutMs: 20 } });
    const response = await request(app).post('/api/generate/video/status').send(reference).expect(504);
    assert.equal(response.body.error.code, 'REQUEST_TIMEOUT');
  }
  const fetch: ProviderFetch = async (url) => String(url) === mediaUrl('fal') ? new Response(new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(new Uint8Array(video.subarray(0, 32))); } }), { headers: { 'Content-Type': 'video/mp4' } }) : String(url).endsWith('/status') ? Response.json({ status: 'COMPLETED' }) : Response.json({ video: { url: mediaUrl('fal') } });
  const app = createApp({ videoGeneration: { fetch, outputTimeoutMs: 30, maxConcurrent: 1 } });
  await request(app).post('/api/generate/video/output').send(reference).expect(504);
  await request(app).post('/api/generate/video/status').send(reference).expect(200);
});

test('short video calls require fresh credentials and independent submit/check limits, with no key registry', async () => {
  const authorizations: string[] = [];
  const app = createApp({ videoGeneration: { maxSubmissionsPerMinute: 1, maxChecksPerMinute: 2, fetch: async (_url, init) => {
    authorizations.push(new Headers(init?.headers).get('Authorization')!); return Response.json({ request_id: jobId, status: 'IN_QUEUE' });
  } } });
  await request(app).post('/api/generate/video').send(input).expect(202);
  await request(app).post('/api/generate/video/status').send({ ...reference, credentials: undefined }).expect(400);
  await request(app).post('/api/generate/video/status').send({ ...reference, credentials: { apiKey: 'different-fake-key' } }).expect(200);
  await request(app).post('/api/generate/video/status').send(reference).expect(200);
  const limited = await request(app).post('/api/generate/video/status').send(reference).expect(429);
  assert.equal(limited.body.error.code, 'STUDIO_BUSY'); assert.equal(limited.headers['retry-after'], '60');
  await request(app).post('/api/generate/video').send(input).expect(429);
  assert.deepEqual(authorizations, [`Key ${key}`, 'Key different-fake-key', `Key ${key}`]);
});

test('video status concurrency is bounded, and a browser disconnect aborts request-scoped work', async () => {
  let arrive!: () => void, aborted!: () => void, first = true;
  const entered = new Promise<void>((resolve) => { arrive = resolve; });
  const disconnected = new Promise<void>((resolve) => { aborted = resolve; });
  const app = createApp({ videoGeneration: { maxConcurrent: 1, fetch: async (_url, init) => {
    if (!first) return Response.json({ request_id: jobId, status: 'IN_QUEUE' });
    first = false; arrive();
    return new Promise<Response>((_resolve, reject) => { init?.signal?.addEventListener('abort', () => { aborted(); reject(new Error('Fake key must not leak')); }, { once: true }); });
  } } });
  const server = app.listen(0, '127.0.0.1');
  try {
    await new Promise<void>((resolve) => { if (server.listening) resolve(); else server.once('listening', resolve); });
    const address = server.address(); assert.ok(address && typeof address === 'object');
    const controller = new AbortController();
    const pending = fetch(`http://127.0.0.1:${address.port}/api/generate/video/status`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(reference), signal: controller.signal });
    await entered;
    await request(app).post('/api/generate/video/status').send(reference).expect(429);
    controller.abort(); await assert.rejects(pending);
    await disconnected;
    await request(app).post('/api/generate/video/status').send(reference).expect(200);
  } finally { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())); }
});
