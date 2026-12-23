import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import request from 'supertest';
import { createApp } from '../server/app.js';

const app = createApp();
const payload = { provider: 'fal', model: 'fal-ai/flux/schnell', prompt: 'A calm, sunlit landscape.', aspectRatio: '1:1' };

test('health advertises live image/video generation and connection tests', async () => {
  const response = await request(app).get('/api/health').expect(200);
  assert.deepEqual(response.body, { status: 'ok', mode: 'studio', capabilities: { image: true, video: true, connectionTests: true } });
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.equal(response.headers['x-powered-by'], undefined);
});
test('image generation requires explicitly supplied credentials on every request', async () => {
  const response = await request(app).post('/api/generate/image').send(payload).expect(400);
  assert.equal(response.body.error.code, 'INVALID_CREDENTIALS');
  assert.equal(response.headers['cache-control'], 'no-store');
});
test('video submission requires its own supported model and explicit credentials', async () => {
  const response = await request(app).post('/api/generate/video').send({ provider: 'fal', model: 'fal-ai/kling-video/v2.5-turbo/pro', prompt: 'A calm camera pan.', aspectRatio: '16:9', duration: 5 }).expect(400);
  assert.equal(response.body.error.code, 'INVALID_CREDENTIALS');
});
test('only supported provider names are accepted, not arbitrary upstream URLs', async () => {
  const response = await request(app).post('/api/generate/image').send({ ...payload, provider: 'https://example.com' }).expect(400);
  assert.equal(response.body.error.code, 'INVALID_PROVIDER');
});
test('unknown generation types and API paths return JSON 404s', async () => {
  await request(app).post('/api/generate/audio').send(payload).expect(404);
  const response = await request(app).get('/api/missing').expect(404);
  assert.equal(response.body.error.code, 'NOT_FOUND');
});
test('prompts must be nonempty strings of at most 2,000 characters', async () => {
  for (const prompt of ['', '   ', 42, 'x'.repeat(2001)]) {
    const response = await request(app).post('/api/generate/image').send({ ...payload, prompt }).expect(400);
    assert.equal(response.body.error.code, 'INVALID_PROMPT');
  }
});
test('a configured model is required and request bodies must be objects', async () => {
  const response = await request(app).post('/api/generate/image').send({ ...payload, model: '' }).expect(400);
  assert.equal(response.body.error.code, 'INVALID_MODEL');
  const array = await request(app).post('/api/generate/image').send([payload]).expect(400);
  assert.equal(array.body.error.code, 'INVALID_REQUEST');
});
test('rejects non-JSON and malformed JSON without exposing parser details', async () => {
  await request(app).post('/api/generate/image').type('text').send('hello').expect(415);
  const response = await request(app).post('/api/generate/image').set('Content-Type', 'application/json').send('{broken').expect(400);
  assert.equal(response.body.error.code, 'INVALID_JSON');
  assert.doesNotMatch(JSON.stringify(response.body), /broken|SyntaxError|stack/);
});
test('oversized bodies are bounded', async () => {
  const response = await request(app).post('/api/generate/image').send({ ...payload, prompt: 'x'.repeat(20000) }).expect(413);
  assert.equal(response.body.error.code, 'BODY_TOO_LARGE');
});
test('cross-site browser requests are rejected; CORS is not enabled', async () => {
  const response = await request(app).post('/api/generate/image').set('Sec-Fetch-Site', 'cross-site').send(payload).expect(403);
  assert.equal(response.body.error.code, 'CROSS_SITE_REQUEST');
  assert.equal(response.headers['access-control-allow-origin'], undefined);
});
test('invalid video requests never echo credentials or prompts', async () => {
  const response = await request(app).post('/api/generate/video').set('Authorization', 'Bearer layout-test-not-a-real-key').send({ ...payload, prompt: 'private-test-prompt' }).expect(400);
  assert.doesNotMatch(JSON.stringify(response.body), /layout-test-not-a-real-key|private-test-prompt/);
});
test('production serves the client under CSP and never sends SPA HTML for API misses', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'vexa-client-'));
  try {
    await writeFile(join(directory, 'index.html'), '<html><body>Vexa test client</body></html>');
    const production = createApp({ clientDirectory: directory });
    const response = await request(production).get('/').expect(200);
    assert.match(response.text, /Vexa test client/);
    assert.match(response.headers['content-security-policy'], /connect-src 'self'/);
    assert.match(response.headers['content-security-policy'], /img-src 'self' data: blob:/);
    assert.match(response.headers['content-security-policy'], /media-src 'self' blob:/);
    const missing = await request(production).get('/api/missing').expect(404);
    assert.equal(missing.body.error.code, 'NOT_FOUND');
  } finally { await rm(directory, { recursive: true, force: true }); }
});
