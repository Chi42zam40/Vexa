import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { createApp } from '../server/app.js';
import type { ProviderFetch } from '../server/providers/types.js';

// Intentionally fake fixtures. Never load or transmit real provider credentials in tests.
const key = 'vexa-test-key-not-a-real-credential';
const accountId = 'a'.repeat(32);
const fixtures = {
  fal: { body: { apiKey: key }, data: { prices: [], has_more: false, next_cursor: null }, url: 'https://api.fal.ai/v1/models/pricing?endpoint_id=fal-ai%2Fflux%2Fdev', authorization: `Key ${key}`, check: 'authenticated-pricing' },
  replicate: { body: { apiKey: key }, data: { type: 'organization', username: 'test-only-account', name: 'Discard me' }, url: 'https://api.replicate.com/v1/account', authorization: `Bearer ${key}`, check: 'authenticated-account' },
  cloudflare: { body: { apiKey: key, accountId }, data: { success: true, errors: [], messages: [], result: [] }, url: `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/models/search?per_page=1`, authorization: `Bearer ${key}`, check: 'account-model-search' },
} as const;

for (const [provider, fixture] of Object.entries(fixtures)) {
  test(`${provider}: one documented, authenticated, read-only request; only a safe result returns`, async () => {
    let calls = 0;
    const providerFetch: ProviderFetch = async (input, init) => {
      calls += 1;
      assert.equal(String(input), fixture.url);
      assert.equal(init?.method, 'GET');
      assert.equal(init?.body, undefined);
      assert.equal(init?.redirect, 'error');
      assert.equal(init?.cache, 'no-store');
      assert.equal(init?.referrerPolicy, 'no-referrer');
      assert.equal(init?.credentials, 'omit');
      assert.equal(new Headers(init?.headers).get('Authorization'), fixture.authorization);
      assert.equal(new Headers(init?.headers).get('Cookie'), null);
      assert.equal(new Headers(init?.headers).get('X-Custom-Secret'), null);
      return Response.json({ ...fixture.data, extra: key });
    };
    const app = createApp({ connectionTests: { fetch: providerFetch } });
    const response = await request(app).post(`/api/providers/${provider}/test`).set('Cookie', 'test-cookie=do-not-forward').set('X-Custom-Secret', key).send(fixture.body).expect(200);
    assert.equal(calls, 1);
    assert.equal(response.body.ok, true);
    assert.equal(response.body.provider, provider);
    assert.equal(response.body.check, fixture.check);
    assert.ok(Number.isFinite(Date.parse(response.body.checkedAt)));
    assert.doesNotMatch(JSON.stringify(response.body), /vexa-test-key|test-only-account|Discard me/);
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.headers['surrogate-control'], 'no-store');
    assert.equal(response.headers['access-control-allow-origin'], undefined);
  });
}

test('Cloudflare normalizes the Account ID without allowing path/host injection', async () => {
  let calls = 0;
  const app = createApp({ connectionTests: { fetch: async (url) => {
    calls += 1;
    assert.equal(String(url), fixtures.cloudflare.url);
    return Response.json(fixtures.cloudflare.data);
  } } });
  await request(app).post('/api/providers/cloudflare/test').send({ apiKey: `  ${key}  `, accountId: ` ${accountId.toUpperCase()} ` }).expect(200);
  for (const badId of ['', 'short', '../other-account', 'https://example.com', `${accountId}/../../user`, 'z'.repeat(32), 42]) {
    const response = await request(app).post('/api/providers/cloudflare/test').send({ apiKey: key, accountId: badId }).expect(400);
    assert.equal(response.body.error.code, 'INVALID_ACCOUNT_ID');
  }
  assert.equal(calls, 1);
});

test('invalid inputs, extra fields, query strings, and unknown providers never reach a provider', async () => {
  let calls = 0;
  const app = createApp({ connectionTests: { fetch: async () => { calls += 1; return Response.json(fixtures.fal.data); } } });
  for (const body of [{}, [], { apiKey: '' }, { apiKey: 42 }, { apiKey: 'Bearer test' }, { apiKey: 'line\r\nbreak' }, { apiKey: 'é' }, { apiKey: 'x'.repeat(2049) }, { apiKey: key, url: 'https://example.com' }, { apiKey: key, accountId }]) {
    await request(app).post('/api/providers/fal/test').send(body).expect(400);
  }
  for (const provider of ['unknown', '__proto__', 'constructor', 'toString']) {
    await request(app).post(`/api/providers/${provider}/test`).send({ apiKey: key }).expect(404);
  }
  const query = await request(app).post('/api/providers/fal/test?apiKey=do-not-use-real-keys-in-urls').send({ apiKey: key }).expect(400);
  assert.equal(query.body.error.code, 'QUERY_NOT_ALLOWED');
  await request(app).post('/api/providers/replicate/test').type('text').send(key).expect(415);
  await request(app).post('/api/providers/replicate/test').set('Content-Type', 'application/json').send(`{"bad":"${key}"`).expect(400);
  await request(app).post('/api/providers/replicate/test').set('Sec-Fetch-Site', 'cross-site').send({ apiKey: key }).expect(403);
  await request(app).get('/api/providers/replicate/test').expect(404);
  assert.equal(calls, 0);
});

for (const [upstreamStatus, code, returnedStatus] of [
  [401, 'PROVIDER_UNAUTHORIZED', 401], [403, 'PROVIDER_FORBIDDEN', 403],
  [429, 'PROVIDER_RATE_LIMITED', 429], [500, 'PROVIDER_CHECK_FAILED', 502],
  [302, 'PROVIDER_CHECK_FAILED', 502], [404, 'PROVIDER_CHECK_FAILED', 502],
] as const) {
  test(`upstream ${upstreamStatus}: sanitized ${code}, no upstream secrets or headers`, async () => {
    const app = createApp({ connectionTests: { fetch: async () => Response.json({ error: key, stack: key }, { status: upstreamStatus, headers: { 'Set-Cookie': key, Location: `https://example.com/${key}`, 'X-Upstream-Secret': key } }) } });
    const response = await request(app).post('/api/providers/replicate/test').send({ apiKey: key }).expect(returnedStatus);
    assert.equal(response.body.error.code, code);
    assert.ok(!JSON.stringify(response.body).includes(key));
    assert.equal(response.headers['set-cookie'], undefined);
    assert.equal(response.headers.location, undefined);
    assert.equal(response.headers['x-upstream-secret'], undefined);
  });
}

test('200 is not enough: malformed JSON, wrong shapes, HTML, and Cloudflare success:false fail closed', async () => {
  const cases: [string, Response][] = [
    ['fal', Response.json({ models: [] })], ['fal', Response.json({ prices: [], error: key })],
    ['replicate', Response.json({})], ['replicate', Response.json({ type: 'user', username: '' })],
    ['cloudflare', Response.json({ success: false, errors: [{ message: key }], result: [] })],
    ['cloudflare', Response.json({ success: true, errors: [], result: null })],
    ['cloudflare', Response.json({ success: true, errors: [key], result: [] })],
    ['fal', new Response('<html>upstream login page</html>', { headers: { 'Content-Type': 'text/html' } })],
    ['fal', new Response(`{"broken":"${key}`, { headers: { 'Content-Type': 'application/json' } })],
  ];
  for (const [provider, upstream] of cases) {
    const app = createApp({ connectionTests: { fetch: async () => upstream } });
    const response = await request(app).post(`/api/providers/${provider}/test`).send(provider === 'cloudflare' ? fixtures.cloudflare.body : fixtures.fal.body).expect(502);
    assert.ok(!JSON.stringify(response.body).includes(key));
    assert.equal(response.body.ok, undefined);
  }
});

test('the response is bounded by size, even without a Content-Length header', async () => {
  const app = createApp({ connectionTests: { fetch: async () => new Response(JSON.stringify({ prices: [], padding: 'x'.repeat(70_000) }), { headers: { 'Content-Type': 'application/json' } }) } });
  const response = await request(app).post('/api/providers/fal/test').send({ apiKey: key }).expect(502);
  assert.equal(response.body.error.code, 'INVALID_PROVIDER_RESPONSE');
});

test('a deadline covers stalled fetches and bodies after headers', async () => {
  const fetchers: ProviderFetch[] = [
    async () => new Promise<Response>(() => {}),
    async () => new Response(new ReadableStream<Uint8Array>({ start() { /* intentionally never responds */ } }), { headers: { 'Content-Type': 'application/json' } }),
  ];
  for (const fetch of fetchers) {
    const app = createApp({ connectionTests: { fetch, timeoutMs: 20 } });
    const response = await request(app).post('/api/providers/fal/test').send({ apiKey: key }).expect(504);
    assert.equal(response.body.error.code, 'PROVIDER_TIMEOUT');
  }
});

test('network exceptions are not logged, wrapped, or returned with credentials', async () => {
  const logged: unknown[][] = [];
  const original = { log: console.log, info: console.info, warn: console.warn, error: console.error };
  for (const method of ['log', 'info', 'warn', 'error'] as const) console[method] = (...args: unknown[]) => { logged.push(args); };
  try {
    const app = createApp({ connectionTests: { fetch: async () => { throw new Error(`private upstream failure ${key}`); } } });
    const response = await request(app).post('/api/providers/fal/test').send({ apiKey: key }).expect(502);
    assert.equal(response.body.error.code, 'PROVIDER_UNREACHABLE');
    assert.ok(!JSON.stringify(response.body).includes(key));
    assert.deepEqual(logged, []);
  } finally { Object.assign(console, original); }
});

test('credentials are mandatory on every request and are never reused between requests', async () => {
  const seen: (string | null)[] = [];
  const app = createApp({ connectionTests: { fetch: async (_url, init) => { seen.push(new Headers(init?.headers).get('Authorization')); return Response.json(fixtures.fal.data); } } });
  await request(app).post('/api/providers/fal/test').send({ apiKey: key }).expect(200);
  await request(app).post('/api/providers/fal/test').send({}).expect(400);
  await request(app).post('/api/providers/fal/test').send({ apiKey: 'different-fake-test-key' }).expect(200);
  assert.deepEqual(seen, [`Key ${key}`, 'Key different-fake-test-key']);
});

test('rate limits contain only counters and return a safe Retry-After', async () => {
  const app = createApp({ connectionTests: { fetch: async () => Response.json(fixtures.fal.data), maxTestsPerMinute: 1 } });
  await request(app).post('/api/providers/fal/test').send({ apiKey: key }).expect(200);
  const response = await request(app).post('/api/providers/fal/test').send({ apiKey: key }).expect(429);
  assert.equal(response.body.error.code, 'TEST_RATE_LIMITED');
  assert.equal(response.headers['retry-after'], '60');
});

test('concurrent checks are bounded', async () => {
  let release!: () => void;
  let markStarted!: () => void;
  const started = new Promise<void>((resolve) => { markStarted = resolve; });
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const app = createApp({ connectionTests: { maxConcurrent: 1, fetch: async () => { markStarted(); await gate; return Response.json(fixtures.fal.data); } } });
  const first = request(app).post('/api/providers/fal/test').send({ apiKey: key }).expect(200).then((value) => value);
  await started;
  await request(app).post('/api/providers/fal/test').send({ apiKey: key }).expect(429);
  release();
  await first;
});
