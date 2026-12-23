import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { ApiError } from '../client/src/lib/api.js';
import { testConnection } from '../client/src/lib/connection-api.js';

// Deliberately fake: these tests never make provider or network requests.
const key = 'not-a-real-connection-client-test-key';
const accountId = 'b'.repeat(32);
const checkedAt = '2026-12-23T12:00:00.000Z';
const checks = { fal: 'authenticated-pricing', replicate: 'authenticated-account', cloudflare: 'account-model-search' } as const;
function safeFailure(code: string) {
  return (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.code, code);
    assert.ok(!error.message.includes(key));
    assert.ok(!JSON.stringify(error).includes(key));
    return true;
  };
}

for (const provider of ['fal', 'replicate', 'cloudflare'] as const) {
  test(`${provider}: connection transport sends only selected-provider JSON and returns known fields`, async () => {
    let calls = 0;
    const fetch = mock.method(globalThis, 'fetch', async (url: Parameters<typeof globalThis.fetch>[0], init?: RequestInit) => {
      calls += 1;
      assert.equal(url, `/api/providers/${provider}/test`);
      assert.equal(init?.method, 'POST');
      assert.equal(init?.credentials, 'omit'); assert.equal(init?.cache, 'no-store');
      assert.equal(init?.redirect, 'error'); assert.equal(init?.referrerPolicy, 'no-referrer');
      assert.deepEqual(JSON.parse(String(init?.body)), { apiKey: key, ...(provider === 'cloudflare' ? { accountId } : {}) });
      assert.deepEqual([...new Headers(init?.headers)], [['content-type', 'application/json']]);
      return Response.json({ ok: true, provider, check: checks[provider], checkedAt, message: key, apiKey: key, accountId, logs: key });
    });
    try {
      const result = await testConnection(provider, { apiKey: ` ${key} `, accountId: accountId.toUpperCase() }, new AbortController().signal);
      assert.equal(calls, 1); assert.equal(result.checkedAt, checkedAt);
      assert.deepEqual(Object.keys(result).sort(), ['check', 'checkedAt', 'message', 'ok', 'provider']);
      assert.equal(result.check, checks[provider]);
      assert.ok(!JSON.stringify(result).includes(key)); assert.ok(!JSON.stringify(result).includes(accountId));
    } finally { fetch.mock.restore(); }
  });
}

test('unknown and prototype error codes never cross the connection-client boundary', async () => {
  for (const code of ['PROVIDER_UNAUTHORIZED', key, '__proto__', 'toString', 'constructor']) {
    const fetch = mock.method(globalThis, 'fetch', async () => Response.json({ error: { code, message: key, stack: key } }, { status: 401 }));
    try {
      await assert.rejects(testConnection('fal', { apiKey: key }, new AbortController().signal), safeFailure(code === 'PROVIDER_UNAUTHORIZED' ? code : 'PROVIDER_CHECK_FAILED'));
    } finally { fetch.mock.restore(); }
  }
});

test('HTML, malformed/oversized JSON, and false or mismatched success checks fail closed', async () => {
  const valid = { ok: true, provider: 'fal', check: checks.fal, checkedAt };
  const responses = [
    new Response(`<html>${key}</html>`, { headers: { 'Content-Type': 'text/html' } }),
    new Response(`{"broken":"${key}`, { headers: { 'Content-Type': 'application/json' } }),
    new Response('{}', { headers: { 'Content-Type': 'application/json', 'Content-Length': '16385' } }),
    Response.json({ ...valid, extra: 'x'.repeat(16384) }),
    new Response(null, { status: 204 }),
    ...[{}, null, [], { ...valid, ok: false }, { ...valid, provider: 'replicate' }, { ...valid, check: checks.replicate }, { ...valid, checkedAt: key }].map((data) => Response.json(data)),
  ];
  for (const response of responses) {
    const fetch = mock.method(globalThis, 'fetch', async () => response);
    try { await assert.rejects(testConnection('fal', { apiKey: key }, new AbortController().signal), safeFailure('INVALID_PROVIDER_RESPONSE')); }
    finally { fetch.mock.restore(); }
  }
});

test('a connection response is byte-bounded and its stream is cancelled, without Content-Length', async () => {
  let cancelled = false, pulls = 0;
  const fetch = mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream<Uint8Array>({
    pull(controller) { pulls += 1; controller.enqueue(new Uint8Array(8192)); },
    cancel() { cancelled = true; },
  }), { headers: { 'Content-Type': 'application/json' } }));
  try {
    await assert.rejects(testConnection('fal', { apiKey: key }, new AbortController().signal), safeFailure('INVALID_PROVIDER_RESPONSE'));
    assert.equal(cancelled, true); assert.ok(pulls <= 4, 'Stop reading rather than materializing an unbounded body');
  } finally { fetch.mock.restore(); }
});

test('pre-cancelled connection tests never send credentials', async () => {
  let calls = 0;
  const fetch = mock.method(globalThis, 'fetch', async () => { calls += 1; return Response.json({}); });
  try {
    const abort = new AbortController(); abort.abort();
    await assert.rejects(testConnection('fal', { apiKey: key }, abort.signal), { name: 'AbortError' });
    assert.equal(calls, 0);
  } finally { fetch.mock.restore(); }
});

test('user cancellation covers stalled connection fetches and bodies, without retrying', async () => {
  for (const stall of ['fetch', 'body'] as const) {
    let arrived!: () => void, cancelled = false, calls = 0;
    const started = new Promise<void>((resolve) => { arrived = resolve; });
    const fetch = mock.method(globalThis, 'fetch', async () => {
      calls += 1;
      if (stall === 'fetch') { arrived(); return new Promise<Response>(() => {}); }
      return new Response(new ReadableStream<Uint8Array>({ pull() { arrived(); }, cancel() { cancelled = true; } }), { headers: { 'Content-Type': 'application/json' } });
    });
    try {
      const abort = new AbortController(), work = testConnection('fal', { apiKey: key }, abort.signal);
      await started; abort.abort(); await assert.rejects(work, { name: 'AbortError' });
      assert.equal(calls, 1); if (stall === 'body') assert.equal(cancelled, true);
    } finally { fetch.mock.restore(); }
  }
});

test('the connection deadline covers a transport that ignores abort and reports only a static timeout', async () => {
  let arrived!: () => void;
  const started = new Promise<void>((resolve) => { arrived = resolve; });
  const deadline = new AbortController();
  const timeout = mock.method(AbortSignal, 'timeout', (milliseconds: number) => { assert.equal(milliseconds, 12_000); return deadline.signal; });
  const fetch = mock.method(globalThis, 'fetch', async () => { arrived(); return new Promise<Response>(() => {}); });
  try {
    const work = testConnection('fal', { apiKey: key }, new AbortController().signal);
    await started; deadline.abort(new DOMException(key, 'TimeoutError'));
    await assert.rejects(work, safeFailure('PROXY_UNAVAILABLE'));
  } finally { fetch.mock.restore(); timeout.mock.restore(); }
});

test('network failures are static, do not expose exception text, and never retry the check', async () => {
  let calls = 0;
  const fetch = mock.method(globalThis, 'fetch', async () => { calls += 1; throw new Error(key); });
  try {
    await assert.rejects(testConnection('fal', { apiKey: key }, new AbortController().signal), safeFailure('PROXY_UNAVAILABLE'));
    assert.equal(calls, 1);
  } finally { fetch.mock.restore(); }
});
