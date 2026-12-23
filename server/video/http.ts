import { VideoGenerationError } from '../../shared/video-errors.js';
import type { VideoProvider } from '../../shared/video-models.js';
import { isRecord } from '../providers/types.js';
import { abortable, cancelResponse, retryAfterSeconds } from '../image/http.js';
import type { VideoContext } from './types.js';
export { abortable, cancelResponse };

export async function fetchVideoUpstream(url: string, init: RequestInit, context: VideoContext): Promise<Response> {
  context.signal.throwIfAborted();
  try { return await abortable(context.fetch(url, { ...init, credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', cache: 'no-store', signal: context.signal }), context.signal); }
  catch { context.signal.throwIfAborted(); throw new VideoGenerationError('PROVIDER_UNREACHABLE'); }
}
export async function readVideoBytes(response: Response, context: VideoContext, limit: number, tooLarge: 'VIDEO_TOO_LARGE' | 'INVALID_PROVIDER_RESPONSE' = 'INVALID_PROVIDER_RESPONSE'): Promise<Buffer> {
  if (!response.body || Number(response.headers.get('content-length')) > limit) {
    cancelResponse(response); throw new VideoGenerationError(response.body ? tooLarge : 'INVALID_PROVIDER_RESPONSE');
  }
  const reader = response.body.getReader();
  const parts: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      context.signal.throwIfAborted();
      const { done, value } = await abortable(reader.read(), context.signal);
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new VideoGenerationError(tooLarge);
      parts.push(Buffer.from(value));
    }
    context.signal.throwIfAborted();
    return Buffer.concat(parts, size);
  } catch (error) {
    try { void reader.cancel().catch(() => {}); } catch { /* No upstream detail is logged. */ }
    context.signal.throwIfAborted();
    throw error instanceof VideoGenerationError ? error : new VideoGenerationError('INVALID_PROVIDER_RESPONSE');
  } finally { reader.releaseLock(); }
}
export function videoProviderFailure(provider: VideoProvider, status: number, data: unknown, retryAfter?: number): VideoGenerationError {
  if (status === 401) return new VideoGenerationError('INVALID_KEY');
  if (status === 402) return new VideoGenerationError('INSUFFICIENT_BALANCE');
  if (status === 429) return new VideoGenerationError('PROVIDER_RATE_LIMITED', retryAfter);
  const body = isRecord(data) ? data : {};
  if (provider === 'fal' && status === 403 && typeof body.detail === 'string'
      && /exhausted balance|insufficient (?:funds|balance|credits?)|not enough credits?|\bTOP_UP\b|top up your balance/i.test(body.detail.slice(0, 4096))) return new VideoGenerationError('INSUFFICIENT_BALANCE');
  if (status === 403) return new VideoGenerationError('PROVIDER_FORBIDDEN');
  if (status === 404 || status === 410) return new VideoGenerationError('MODEL_UNAVAILABLE');
  const details = Array.isArray(body.detail) ? body.detail.slice(0, 20) : [];
  if (details.some((item) => isRecord(item) && item.type === 'content_policy_violation')) return new VideoGenerationError('CONTENT_BLOCKED');
  if (status === 408 || status === 504) return new VideoGenerationError('REQUEST_TIMEOUT');
  if (status === 400 || status === 422) return new VideoGenerationError('INPUT_REJECTED');
  return new VideoGenerationError('PROVIDER_UNAVAILABLE');
}
async function json(response: Response, context: VideoContext, limit: number) {
  if (!response.headers.get('content-type')?.toLowerCase().includes('application/json')) {
    cancelResponse(response); throw new VideoGenerationError('INVALID_PROVIDER_RESPONSE');
  }
  try { return JSON.parse((await readVideoBytes(response, context, limit)).toString('utf8')) as unknown; }
  catch (error) { context.signal.throwIfAborted(); throw error instanceof VideoGenerationError ? error : new VideoGenerationError('INVALID_PROVIDER_RESPONSE'); }
}
export async function videoProviderJson(provider: VideoProvider, url: string, init: RequestInit, context: VideoContext) {
  const response = await fetchVideoUpstream(url, init, context);
  if (!response.ok) {
    let data: unknown;
    try { data = await json(response, context, 32 * 1024); } catch { context.signal.throwIfAborted(); }
    throw videoProviderFailure(provider, response.status, data, retryAfterSeconds(response.headers.get('retry-after')));
  }
  // Replicate can echo the starting image in prediction.input. Bound it, then discard it.
  return json(response, context, 2 * 1024 * 1024);
}
