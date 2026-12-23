import { Router, type Request } from 'express';
import { getProvider } from './providers/index.js';
import { isRecord, ProviderError, type ProviderAdapter, type ProviderCredentials, type ProviderFetch } from './providers/types.js';

export interface ConnectionTestOptions {
  fetch?: ProviderFetch;
  timeoutMs?: number;
  maxTestsPerMinute?: number;
  maxConcurrent?: number;
}

function consumeCredentials(request: Request, provider: ProviderAdapter): ProviderCredentials {
  const body: unknown = request.body;
  request.body = undefined;
  try { return provider.parseCredentials(body); }
  finally {
    // Release parsed input references early; this is not a claim of secure memory erasure.
    if (isRecord(body)) for (const key of Object.keys(body)) delete body[key];
  }
}

export function createConnectionTests(options: ConnectionTestOptions = {}) {
  const router = Router();
  const providerFetch = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 8000;
  // Rate/concurrency counters contain no credentials, account details, or IP addresses.
  let windowStarted = Date.now();
  let testsThisMinute = 0;
  let active = 0;

  router.post('/:provider/test', async (request, response) => {
    let credentials: ProviderCredentials | undefined;
    let reserved = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    let timedOut = false;
    const onDisconnect = () => { if (!response.writableEnded) controller.abort(); };
    response.on('close', onDisconnect);

    try {
      const provider = getProvider(request.params.provider);
      if (!provider) throw new ProviderError(404, 'UNKNOWN_PROVIDER', 'Choose fal.ai, Replicate, or Cloudflare Workers AI.');
      if (Object.keys(request.query).length) throw new ProviderError(400, 'QUERY_NOT_ALLOWED', 'Do not put keys or account details in URLs. Use the JSON request body.');
      if (!request.is('application/json')) throw new ProviderError(415, 'JSON_REQUIRED', 'Send an application/json request.');
      credentials = consumeCredentials(request, provider);

      if (Date.now() - windowStarted >= 60_000) { windowStarted = Date.now(); testsThisMinute = 0; }
      if (testsThisMinute >= (options.maxTestsPerMinute ?? 30) || active >= (options.maxConcurrent ?? 4)) {
        response.setHeader('Retry-After', '60');
        throw new ProviderError(429, 'TEST_RATE_LIMITED', 'Too many connection checks. Wait a minute and try again.');
      }
      testsThisMinute += 1;
      active += 1;
      reserved = true;
      timer = setTimeout(() => { timedOut = true; controller.abort(); }, timeoutMs);

      const result = await provider.test(credentials, { fetch: providerFetch, signal: controller.signal });
      if (!response.destroyed) response.json({ ok: true, provider: provider.id, ...result, checkedAt: new Date().toISOString() });
    } catch (error: unknown) {
      if (response.destroyed) return;
      if (timedOut) {
        response.status(504).json({ error: { code: 'PROVIDER_TIMEOUT', message: 'The provider took too long to respond. Try the connection check again.' } });
      } else if (error instanceof ProviderError) {
        response.status(error.status).json({ error: { code: error.code, message: error.message } });
      } else {
        response.status(502).json({ error: { code: 'PROVIDER_CHECK_FAILED', message: 'The connection check could not be completed. Please try again.' } });
      }
    } finally {
      if (timer) clearTimeout(timer);
      response.off('close', onDisconnect);
      request.body = undefined;
      if (credentials) { credentials.apiKey = ''; credentials.accountId = undefined; }
      if (reserved) active -= 1;
    }
  });

  return router;
}
