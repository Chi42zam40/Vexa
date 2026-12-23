import { abortableRequest } from './http';
import { VideoGenerationError, isVideoErrorCode } from '../../../shared/video-errors';
import { isVideoJobId, MAX_VIDEO_BYTES, videoJobStatuses, type VideoJobUpdate, type VideoProvider, type VideoRatio } from '../../../shared/video-models';
import { normalizeCredentials, type ProviderCredentials } from '../providers/types';
export interface VideoSubmission { provider: VideoProvider; model: string; prompt: string; duration: number; aspectRatio: VideoRatio | 'source'; startingImage?: string }
export interface VideoJobReference { provider: VideoProvider; model: string; jobId: string }

export const abortableVideo = abortableRequest;
async function read(response: Response, signal: AbortSignal, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.body || Number(response.headers.get('content-length')) > limit) {
    void response.body?.cancel().catch(() => {});
    throw new VideoGenerationError(limit === MAX_VIDEO_BYTES ? 'VIDEO_TOO_LARGE' : 'INVALID_PROVIDER_RESPONSE');
  }
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await abortableVideo(reader.read(), signal);
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new VideoGenerationError(limit === MAX_VIDEO_BYTES ? 'VIDEO_TOO_LARGE' : 'INVALID_PROVIDER_RESPONSE');
      parts.push(value);
    }
    signal.throwIfAborted();
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
    return bytes;
  } catch (error) {
    try { void reader.cancel().catch(() => {}); } catch { /* Never log response content. */ }
    throw error;
  } finally { reader.releaseLock(); }
}
async function post(path: string, input: VideoSubmission | VideoJobReference, credentials: ProviderCredentials, signal: AbortSignal, output = false): Promise<unknown> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(output ? 100_000 : 25_000)]);
  try {
    deadline.throwIfAborted();
    const response = await abortableVideo(fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: output ? 'video/mp4,application/json' : 'application/json' },
      credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: deadline,
      body: JSON.stringify({ ...input, credentials: normalizeCredentials(input.provider, credentials) }),
    }), deadline);
    if (!response.ok) {
      let data: unknown;
      try { data = JSON.parse(new TextDecoder().decode(await read(response, deadline, 16 * 1024))) as unknown; } catch { deadline.throwIfAborted(); }
      const error = data && typeof data === 'object' && 'error' in data ? data.error : undefined;
      const fallback = response.status === 401 ? 'INVALID_KEY' : response.status === 402 ? 'INSUFFICIENT_BALANCE' : response.status === 403 ? 'PROVIDER_FORBIDDEN'
        : response.status === 429 ? 'PROVIDER_RATE_LIMITED' : response.status === 504 ? 'REQUEST_TIMEOUT' : 'INVALID_PROVIDER_RESPONSE';
      const code = error && typeof error === 'object' && 'code' in error && isVideoErrorCode(error.code) ? error.code : fallback;
      const retry = Number(response.headers.get('retry-after'));
      throw new VideoGenerationError(code, Number.isInteger(retry) && retry > 0 ? Math.min(3600, retry) : undefined);
    }
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (output) {
      if (mime !== 'video/mp4') { void response.body?.cancel().catch(() => {}); throw new VideoGenerationError('INVALID_VIDEO'); }
      const bytes = await read(response, deadline, MAX_VIDEO_BYTES);
      if (bytes.length < 24 || new TextDecoder().decode(bytes.subarray(4, 8)) !== 'ftyp') throw new VideoGenerationError('INVALID_VIDEO');
      return new Blob([bytes.buffer], { type: 'video/mp4' });
    }
    if (mime !== 'application/json') { void response.body?.cancel().catch(() => {}); throw new VideoGenerationError('INVALID_PROVIDER_RESPONSE'); }
    return JSON.parse(new TextDecoder().decode(await read(response, deadline, 16 * 1024))) as unknown;
  } catch (error) {
    signal.throwIfAborted();
    if (deadline.aborted) throw new VideoGenerationError('REQUEST_TIMEOUT');
    throw error instanceof VideoGenerationError ? error : new VideoGenerationError('PROXY_UNAVAILABLE');
  }
}
function job(data: unknown, expectedId?: string): VideoJobUpdate {
  const value = data && typeof data === 'object' && 'job' in data ? data.job : undefined;
  if (!value || typeof value !== 'object' || !('id' in value) || !isVideoJobId(value.id) || (expectedId && value.id !== expectedId)
      || !('status' in value) || !videoJobStatuses.some((status) => status === value.status)) throw new VideoGenerationError('INVALID_PROVIDER_RESPONSE');
  const position = 'queuePosition' in value && typeof value.queuePosition === 'number' && Number.isInteger(value.queuePosition) && value.queuePosition >= 0 && value.queuePosition <= 1_000_000 ? value.queuePosition : undefined;
  return { id: value.id, status: value.status as VideoJobUpdate['status'], ...(position !== undefined ? { queuePosition: position } : {}) };
}
export async function submitVideo(input: VideoSubmission, credentials: ProviderCredentials, signal: AbortSignal): Promise<VideoJobUpdate> { return job(await post('/api/generate/video', input, credentials, signal)); }
export async function checkVideo(input: VideoJobReference, credentials: ProviderCredentials, signal: AbortSignal): Promise<VideoJobUpdate> { return job(await post('/api/generate/video/status', input, credentials, signal), input.jobId); }
export async function retrieveVideo(input: VideoJobReference, credentials: ProviderCredentials, signal: AbortSignal): Promise<Blob> { return await post('/api/generate/video/output', input, credentials, signal, true) as Blob; }
