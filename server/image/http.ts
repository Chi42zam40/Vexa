import { ImageGenerationError } from '../../shared/image-errors.js';
import type { ImageProvider } from '../../shared/image-models.js';
import { isRecord } from '../providers/types.js';
import type { ImageContext } from './types.js';

export function cancelResponse(response: Response) {
  try { void response.body?.cancel().catch(() => {}); } catch { /* Never log upstream details. */ }
}
export function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => { signal.removeEventListener('abort', onAbort); reject(signal.reason); };
    work.then((value) => { signal.removeEventListener('abort', onAbort); resolve(value); },
      (error: unknown) => { signal.removeEventListener('abort', onAbort); reject(error); });
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
}
export function waitForPoll(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => { clearTimeout(timer); signal.removeEventListener('abort', onAbort); reject(signal.reason); };
    const timer = setTimeout(() => { signal.removeEventListener('abort', onAbort); resolve(); }, ms);
    if (signal.aborted) onAbort(); else signal.addEventListener('abort', onAbort, { once: true });
  });
}
export function retryAfterSeconds(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = /^\d+$/.test(value) ? Number(value) : Math.ceil((Date.parse(value) - Date.now()) / 1000);
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(3600, Math.ceil(seconds)) : undefined;
}

/** Bounds fetch AND response-body work. URLs/headers originate only in provider adapters. */
export async function fetchUpstream(url: string, init: RequestInit, context: ImageContext): Promise<Response> {
  context.signal.throwIfAborted();
  try {
    return await abortable(context.fetch(url, {
      ...init, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store', signal: context.signal,
    }), context.signal);
  } catch {
    context.signal.throwIfAborted();
    throw new ImageGenerationError('PROVIDER_UNREACHABLE');
  }
}

export async function readBytes(response: Response, limit: number, context: ImageContext, tooLarge: 'IMAGE_TOO_LARGE' | 'INVALID_IMAGE' = 'INVALID_IMAGE'): Promise<Buffer> {
  if (!response.body || Number(response.headers.get('content-length')) > limit) {
    cancelResponse(response);
    throw new ImageGenerationError(response.body ? tooLarge : 'INVALID_IMAGE');
  }
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      context.signal.throwIfAborted();
      const { value, done } = await abortable(reader.read(), context.signal);
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new ImageGenerationError(tooLarge);
      chunks.push(Buffer.from(value));
    }
    context.signal.throwIfAborted();
    return Buffer.concat(chunks, size);
  } catch (error) {
    try { void reader.cancel().catch(() => {}); } catch { /* Nonblocking cleanup. */ }
    context.signal.throwIfAborted();
    throw error instanceof ImageGenerationError ? error : new ImageGenerationError('INVALID_IMAGE');
  } finally { reader.releaseLock(); }
}

export function providerFailure(provider: ImageProvider, status: number, data: unknown, retryAfter?: number): ImageGenerationError {
  const body = isRecord(data) ? data : {};
  const cfCodes = Array.isArray(body.errors) ? body.errors.slice(0, 20).filter(isRecord).map((error) => error.code) : [];
  if (provider === 'cloudflare') {
    if (cfCodes.includes(3036) || cfCodes.includes(4006)) return new ImageGenerationError('QUOTA_EXCEEDED');
    if (cfCodes.includes(5035)) return new ImageGenerationError('PAID_PLAN_REQUIRED');
    if (cfCodes.includes(9109)) return new ImageGenerationError('INVALID_KEY');
    // Cloudflare also uses "authentication error" for insufficient scope: do not mislabel as an invalid token.
    if (cfCodes.includes(10000)) return new ImageGenerationError('PROVIDER_FORBIDDEN');
  }
  if (status === 401) return new ImageGenerationError('INVALID_KEY');
  if (status === 402) return new ImageGenerationError('INSUFFICIENT_BALANCE');
  if (status === 429) return new ImageGenerationError('PROVIDER_RATE_LIMITED', retryAfter);
  // Legacy fal billing locks have no machine-readable error type. Inspect only this bounded field.
  if (provider === 'fal' && status === 403 && typeof body.detail === 'string'
      && /exhausted balance|insufficient (?:funds|balance|credits?)|not enough credits?|\bTOP_UP\b|top up your balance/i.test(body.detail.slice(0, 4096))) {
    return new ImageGenerationError('INSUFFICIENT_BALANCE');
  }
  if (status === 403) return new ImageGenerationError('PROVIDER_FORBIDDEN');
  if (status === 404 || status === 410) return new ImageGenerationError('MODEL_UNAVAILABLE');
  const details = Array.isArray(body.detail) ? body.detail.slice(0, 20) : [];
  if (details.some((item) => isRecord(item) && item.type === 'content_policy_violation')) return new ImageGenerationError('CONTENT_BLOCKED');
  if (status === 408 || status === 504) return new ImageGenerationError('GENERATION_TIMEOUT');
  if (status === 400 || status === 422) return new ImageGenerationError('INPUT_REJECTED');
  return new ImageGenerationError('PROVIDER_UNAVAILABLE');
}

export async function readJson(response: Response, context: ImageContext, limit = 14 * 1024 * 1024): Promise<unknown> {
  if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    cancelResponse(response);
    throw new ImageGenerationError('INVALID_IMAGE');
  }
  try { return JSON.parse((await readBytes(response, limit, context)).toString('utf8')) as unknown; }
  catch (error) {
    context.signal.throwIfAborted();
    throw error instanceof ImageGenerationError ? error : new ImageGenerationError('INVALID_IMAGE');
  }
}
export async function providerJson(provider: ImageProvider, url: string, init: RequestInit, context: ImageContext): Promise<unknown> {
  const response = await fetchUpstream(url, init, context);
  if (!response.ok) {
    let data: unknown;
    try { data = await readJson(response, context, 32 * 1024); } catch { context.signal.throwIfAborted(); }
    throw providerFailure(provider, response.status, data, retryAfterSeconds(response.headers.get('retry-after')));
  }
  return readJson(response, context);
}
