import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import request from 'supertest';
import { createApp } from '../server/app.js';
import { parseAppOrigin } from '../server/security.js';

const origin = 'https://studio.example';
const fakeKey = 'security-test-only-not-a-real-key';

test('public APP_ORIGIN is normalized, while unsafe or malformed configuration fails without echoing its value', () => {
  for (const value of [undefined, '']) assert.equal(parseAppOrigin(value), undefined);
  for (const [value, expected] of [
    [origin, origin], ['https://STUDIO.example:443/', origin], ['https://studio.example:8443', 'https://studio.example:8443'],
    ['http://localhost:3001', 'http://localhost:3001'], ['http://127.0.0.1:3001/', 'http://127.0.0.1:3001'], ['http://[::1]:3001', 'http://[::1]:3001'],
  ]) assert.equal(parseAppOrigin(value), expected);
  for (const value of [fakeKey, 'null', '//studio.example', 'http://studio.example', 'file:///tmp/studio', 'javascript:alert(1)',
    `https://${fakeKey}@studio.example`, `https://user:${fakeKey}@studio.example`, `https://studio.example/${fakeKey}`, `https://studio.example/?token=${fakeKey}`, `https://studio.example/#${fakeKey}`]) {
    assert.throws(() => parseAppOrigin(value), (error: unknown) => error instanceof Error && error.message.startsWith('APP_ORIGIN must') && !error.message.includes(fakeKey));
  }
});

test('cross-site, same-site sibling, opaque, and conflicting browser origins are denied before parsing or forwarding keys', async () => {
  let calls = 0;
  const app = createApp({ appOrigin: origin, connectionTests: { fetch: async () => { calls += 1; return Response.json({ prices: [] }); } } });
  for (const headers of [
    { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' }, { Origin: 'https://sibling.example' },
    { Origin: 'null' }, { Origin: 'https://studio.example.evil.invalid' }, { Origin: 'https://studio.example:8443' },
    { Origin: 'http://studio.example' }, { Origin: 'https://other.example', 'Sec-Fetch-Site': 'same-origin' },
  ]) {
    const response = await request(app).post('/api/providers/fal/test').set(headers).set('Content-Type', 'application/json').send(`{broken ${fakeKey}`).expect(403);
    assert.equal(response.body.error.code, 'CROSS_SITE_REQUEST');
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.headers['access-control-allow-origin'], undefined);
    assert.ok(!JSON.stringify(response.body).includes(fakeKey));
  }
  assert.equal(calls, 0);
});

test('same-origin requests work behind a proxy; Origin checks do not pretend to authenticate headerless clients', async () => {
  let calls = 0;
  const app = createApp({ appOrigin: origin, connectionTests: { fetch: async () => { calls += 1; return Response.json({ prices: [] }); } } });
  // Host/forwarded headers are NOT trusted to derive the allowed public origin.
  for (const headers of [{ Origin: origin, 'Sec-Fetch-Site': 'same-origin' }, { Origin: origin }, {}, { 'Sec-Fetch-Site': 'none' }]) {
    await request(app).post('/api/providers/fal/test').set(headers).set('Host', 'internal-proxy.invalid').set('X-Forwarded-Host', 'untrusted.invalid').send({ apiKey: fakeKey }).expect(200);
  }
  assert.equal(calls, 4);
  // No stored credential or ambient session is available to callers without their own key.
  await request(app).post('/api/providers/fal/test').send({}).expect(400);
  assert.equal(calls, 4);
});

test('development API still refuses same-site browser drives without locking the Arena page into an iframe policy', async () => {
  const app = createApp();
  await request(app).get('/api/health').set('Sec-Fetch-Site', 'same-site').expect(403);
  const response = await request(app).get('/api/health').set('Sec-Fetch-Site', 'same-origin').expect(200);
  assert.equal(response.headers['x-frame-options'], undefined);
});

test('production HTML blocks framing and native form submission, never caches the app shell, and serves no server env/source files', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'vexa-security-'));
  try {
    await writeFile(join(directory, 'index.html'), '<!doctype html><html><body>safe-test-shell</body></html>');
    await writeFile(join(directory, '.env'), fakeKey);
    const app = createApp({ clientDirectory: directory, appOrigin: origin });
    for (const path of ['/', '/index.html', '/settings']) {
      const response = await request(app).get(path).expect(200);
      assert.match(response.headers['content-security-policy'], /frame-ancestors 'none'/);
      assert.match(response.headers['content-security-policy'], /form-action 'none'/);
      assert.match(response.headers['content-security-policy'], /base-uri 'none'/);
      assert.match(response.headers['content-security-policy'], /script-src 'self'/);
      assert.doesNotMatch(response.headers['content-security-policy'], /unsafe-inline|unsafe-eval|https:\/\/\*/);
      assert.equal(response.headers['x-frame-options'], 'DENY');
      assert.equal(response.headers['cache-control'], 'no-store');
      assert.equal(response.headers['referrer-policy'], 'no-referrer');
      assert.equal(response.headers['x-content-type-options'], 'nosniff');
      assert.equal(response.headers['cross-origin-resource-policy'], 'same-origin');
      assert.match(response.headers['permissions-policy'], /camera=\(\).*microphone=\(\)/);
      assert.equal(response.headers['x-powered-by'], undefined);
    }
    for (const path of ['/.env', '/server/index.ts', '/package.json']) {
      const response = await request(app).get(path);
      assert.ok(!response.text.includes(fakeKey));
      assert.ok(!response.text.includes('process.env'));
    }
    const missing = await request(app).get('/api/unknown').expect(404);
    assert.match(missing.headers['content-type'], /application\/json/);
    assert.equal(missing.headers['cache-control'], 'no-store');
  } finally { await rm(directory, { recursive: true, force: true }); }
});
