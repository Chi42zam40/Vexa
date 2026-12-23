import { ProviderError, type CheckContext } from './types.js';

const MAX_RESPONSE_BYTES = 64 * 1024;

function cancelBody(response: Response) {
  try { void response.body?.cancel().catch(() => {}); } catch { /* Discard without logging upstream details. */ }
}

// Bound the whole operation, including a response body that stalls after headers.
function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => { signal.removeEventListener('abort', onAbort); reject(signal.reason); };
    // Always observe work's rejection, including when cancellation already happened.
    work.then((value) => { signal.removeEventListener('abort', onAbort); resolve(value); },
      (error: unknown) => { signal.removeEventListener('abort', onAbort); reject(error); });
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Only provider modules supply these fixed HTTPS URLs and Authorization values.
 * No redirects, retries, cookies, incoming headers, raw error bodies, or logging.
 */
export async function getProviderJson(url: string, authorization: string, context: CheckContext): Promise<unknown> {
  let response: Response;
  try {
    response = await abortable(context.fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: authorization },
      credentials: 'omit', referrerPolicy: 'no-referrer',
      redirect: 'error',
      cache: 'no-store',
      signal: context.signal,
    }), context.signal);
  } catch {
    context.signal.throwIfAborted();
    throw new ProviderError(502, 'PROVIDER_UNREACHABLE', 'The provider could not be reached. Check your network or server outbound access and try again.');
  }

  if (!response.ok) {
    cancelBody(response);
    if (response.status === 401) throw new ProviderError(401, 'PROVIDER_UNAUTHORIZED', 'The provider rejected the key or token. Check that it was copied correctly and has not expired or been revoked.');
    if (response.status === 403) throw new ProviderError(403, 'PROVIDER_FORBIDDEN', 'The provider denied this check. Review the token permissions, account scope, and any IP restrictions. This does not necessarily mean the key is invalid.');
    if (response.status === 429) throw new ProviderError(429, 'PROVIDER_RATE_LIMITED', 'The provider rate-limited this check. Wait a moment before trying again.');
    throw new ProviderError(502, 'PROVIDER_CHECK_FAILED', 'The provider could not complete the read-only check. Check your account settings or try again later.');
  }

  if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')
      || Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES || !response.body) {
    cancelBody(response);
    throw new ProviderError(502, 'INVALID_PROVIDER_RESPONSE', 'The provider returned an unexpected response. Please try again later.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  try {
    while (true) {
      context.signal.throwIfAborted();
      const { value, done } = await abortable(reader.read(), context.signal);
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) throw new Error('Response limit');
      text += decoder.decode(value, { stream: true });
    }
    context.signal.throwIfAborted();
    return JSON.parse(text + decoder.decode()) as unknown;
  } catch {
    try { void reader.cancel().catch(() => {}); } catch { /* No upstream error data leaves this boundary. */ }
    context.signal.throwIfAborted();
    throw new ProviderError(502, 'INVALID_PROVIDER_RESPONSE', 'The provider returned an unexpected response. Please try again later.');
  } finally {
    reader.releaseLock();
  }
}
