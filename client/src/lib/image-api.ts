import { abortableRequest } from './http';
import { ImageGenerationError, isImageErrorCode } from '../../../shared/image-errors';
import { MAX_IMAGE_BYTES, type ImageRatio } from '../../../shared/image-models';
import { normalizeCredentials, type ProviderCredentials, type ProviderId } from '../providers/types';

export interface ImageRequest { provider: ProviderId; model: string; prompt: string; aspectRatio: ImageRatio }

async function readBody(response: Response, signal: AbortSignal, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  if (!response.body || Number(response.headers.get('content-length')) > limit) {
    void response.body?.cancel().catch(() => {});
    throw new ImageGenerationError('IMAGE_TOO_LARGE');
  }
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await abortableRequest(reader.read(), signal);
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new ImageGenerationError('IMAGE_TOO_LARGE');
      parts.push(value);
    }
    signal.throwIfAborted();
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
    return bytes;
  } catch (error) {
    try { void reader.cancel().catch(() => {}); } catch { /* Do not log response content. */ }
    throw error;
  } finally { reader.releaseLock(); }
}

/** Explicit Generate action only. Never a GET/query string, storage write, log, or automatic retry. */
export async function requestImage(input: ImageRequest, credentials: ProviderCredentials, signal: AbortSignal): Promise<Blob> {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(130_000)]);
  try {
    deadline.throwIfAborted();
    const response = await abortableRequest(fetch('/api/generate/image', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'image/png,image/jpeg,image/webp,application/json' },
      credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: deadline,
      body: JSON.stringify({ ...input, credentials: normalizeCredentials(input.provider, credentials) }),
    }), deadline);
    if (!response.ok) {
      const fallback = response.status === 401 ? 'INVALID_KEY' : response.status === 402 ? 'INSUFFICIENT_BALANCE'
        : response.status === 429 ? 'PROVIDER_RATE_LIMITED' : response.status === 403 ? 'PROVIDER_FORBIDDEN'
          : response.status === 504 ? 'GENERATION_TIMEOUT' : 'GENERATION_FAILED';
      let data: unknown;
      try { data = JSON.parse(new TextDecoder().decode(await readBody(response, deadline, 16 * 1024))) as unknown; }
      catch { deadline.throwIfAborted(); }
      const error = data && typeof data === 'object' && 'error' in data ? data.error : undefined;
      const code = error && typeof error === 'object' && 'code' in error && isImageErrorCode(error.code) ? error.code : fallback;
      const retry = Number(response.headers.get('retry-after'));
      // Never trust message/title/URL fields from an upstream/proxy error, even if its code is known.
      throw new ImageGenerationError(code, Number.isInteger(retry) && retry > 0 ? Math.min(3600, retry) : undefined);
    }
    const mime = response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
    if (!mime || !['image/png', 'image/jpeg', 'image/webp'].includes(mime)) {
      void response.body?.cancel().catch(() => {});
      throw new ImageGenerationError('INVALID_IMAGE');
    }
    const bytes = await readBody(response, deadline, MAX_IMAGE_BYTES);
    if (!bytes.byteLength) throw new ImageGenerationError('INVALID_IMAGE');
    return new Blob([bytes.buffer], { type: mime });
  } catch (error) {
    signal.throwIfAborted();
    if (deadline.aborted) throw new ImageGenerationError('GENERATION_TIMEOUT');
    throw error instanceof ImageGenerationError ? error : new ImageGenerationError('PROXY_UNAVAILABLE');
  }
}
