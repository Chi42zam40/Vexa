import { ApiError } from './api';
import { abortableRequest } from './http';
import { normalizeCredentials, type ProviderCredentials, type ProviderId } from '../providers/types';

export interface ConnectionCheck {
  ok: true;
  provider: ProviderId;
  check: string;
  message: string;
  checkedAt: string;
}

// Never display an untrusted proxy/upstream error string: it might contain a secret.
const errors: Record<string, string> = {
  INVALID_KEY: 'Enter the key or token without spaces, line breaks, or an Authorization prefix.',
  INVALID_ACCOUNT_ID: 'Enter your 32-character Cloudflare Account ID, not a Zone ID.',
  PROVIDER_UNAUTHORIZED: 'The provider rejected this key or token. Check for a copy error, expiration, or revocation.',
  PROVIDER_FORBIDDEN: 'The provider denied this check. Review the token permissions, account scope, and any IP restrictions. The key is not necessarily invalid.',
  PROVIDER_RATE_LIMITED: 'The provider rate-limited this check. Wait a moment and try again.',
  TEST_RATE_LIMITED: 'Too many connection checks. Wait a minute and try again.',
  PROVIDER_TIMEOUT: 'The provider took too long to respond. Try the connection check again.',
  PROVIDER_UNREACHABLE: 'The provider could not be reached. Check your network or the server’s outbound access and try again.',
  INVALID_PROVIDER_RESPONSE: 'The provider returned an unexpected response. The connection could not be verified.',
  PROVIDER_CHECK_FAILED: 'The connection could not be verified. Check the key, account details, and permissions, or try again later.',
};
const checks: Record<ProviderId, { check: string; message: string }> = {
  fal: { check: 'authenticated-pricing', message: 'fal.ai accepted the key for an authenticated pricing lookup. No model was run.' },
  replicate: { check: 'authenticated-account', message: 'Replicate accepted the token for its account endpoint. No prediction was created.' },
  cloudflare: { check: 'account-model-search', message: 'Cloudflare accepted the token and Account ID for Workers AI model search. No inference was run.' },
};

async function readCheckJson(response: Response, signal: AbortSignal): Promise<unknown> {
  const limit = 16 * 1024;
  if (!response.body || response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json'
      || Number(response.headers.get('content-length')) > limit) {
    try { void response.body?.cancel().catch(() => {}); } catch { /* No raw response is logged. */ }
    throw new ApiError(errors.INVALID_PROVIDER_RESPONSE, 'INVALID_PROVIDER_RESPONSE');
  }
  const reader = response.body.getReader(), decoder = new TextDecoder();
  let bytes = 0, text = '';
  try {
    for (;;) {
      signal.throwIfAborted();
      const { value, done } = await abortableRequest(reader.read(), signal);
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) throw new Error();
      text += decoder.decode(value, { stream: true });
    }
    signal.throwIfAborted();
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch {
    try { void reader.cancel().catch(() => {}); } catch { /* No raw response is logged. */ }
    signal.throwIfAborted();
    throw new ApiError(errors.INVALID_PROVIDER_RESPONSE, 'INVALID_PROVIDER_RESPONSE');
  } finally { reader.releaseLock(); }
}

export async function testConnection(provider: ProviderId, credentials: ProviderCredentials, signal: AbortSignal): Promise<ConnectionCheck> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(12_000)]);
  try {
    deadline.throwIfAborted();
    let response: Response;
    try {
      response = await abortableRequest(fetch(`/api/providers/${provider}/test`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
        body: JSON.stringify(normalizeCredentials(provider, credentials)), signal: deadline,
      }), deadline);
    } catch {
      deadline.throwIfAborted();
      throw new ApiError('The connection check could not reach the proxy. Start the backend and try again.', 'PROXY_UNAVAILABLE');
    }
    const data = await readCheckJson(response, deadline);
    deadline.throwIfAborted();
    if (!response.ok) {
      const error = data && typeof data === 'object' && 'error' in data ? data.error : undefined;
      const candidate = error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : '';
      const code = Object.hasOwn(errors, candidate) ? candidate : 'PROVIDER_CHECK_FAILED';
      throw new ApiError(errors[code], code);
    }
    if (!data || typeof data !== 'object' || !('ok' in data) || data.ok !== true
        || !('provider' in data) || data.provider !== provider || !('check' in data) || data.check !== checks[provider].check
        || !('checkedAt' in data) || typeof data.checkedAt !== 'string' || !Number.isFinite(Date.parse(data.checkedAt))) {
      throw new ApiError(errors.INVALID_PROVIDER_RESPONSE, 'INVALID_PROVIDER_RESPONSE');
    }
    // Construct a bounded, known result; do not pass arbitrary server fields to UI or storage.
    return { ok: true, provider, ...checks[provider], checkedAt: new Date(data.checkedAt).toISOString() };
  } catch (failure) {
    signal.throwIfAborted();
    if (deadline.aborted) throw new ApiError('The connection check timed out. Try again later.', 'PROXY_UNAVAILABLE');
    throw failure instanceof ApiError ? failure : new ApiError(errors.INVALID_PROVIDER_RESPONSE, 'INVALID_PROVIDER_RESPONSE');
  }
}
