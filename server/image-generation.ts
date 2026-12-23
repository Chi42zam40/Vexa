import { Router, type Request } from 'express';
import { ImageGenerationError, imageErrors, isImageErrorCode } from '../shared/image-errors.js';
import { findImageModel, findImageRatio } from '../shared/image-models.js';
import type { ImageInput } from './image/types.js';
import { getProvider } from './providers/index.js';
import { isRecord, ProviderError, type ProviderAdapter, type ProviderCredentials, type ProviderFetch } from './providers/types.js';

export interface ImageGenerationOptions {
  fetch?: ProviderFetch;
  timeoutMs?: number;
  pollIntervalMs?: number;
  maxRequestsPerMinute?: number;
  maxConcurrent?: number;
}

function consumeRequest(request: Request): { provider: ProviderAdapter; input: ImageInput; credentials: ProviderCredentials } {
  const body: unknown = request.body;
  request.body = undefined;
  try {
    if (!isRecord(body) || Object.keys(body).some((key) => !['provider', 'model', 'prompt', 'aspectRatio', 'credentials'].includes(key))) throw new ImageGenerationError('INVALID_REQUEST');
    const provider = typeof body.provider === 'string' ? getProvider(body.provider) : undefined;
    if (!provider) throw new ImageGenerationError('INVALID_PROVIDER');
    const model = findImageModel(provider.id, body.model);
    if (!model) throw new ImageGenerationError('INVALID_MODEL');
    if (typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 2000) throw new ImageGenerationError('INVALID_PROMPT');
    const ratio = findImageRatio(body.aspectRatio);
    if (!ratio || !model.ratios.includes(ratio.value)) throw new ImageGenerationError('INVALID_ASPECT_RATIO');
    const credentials = provider.parseCredentials(body.credentials);
    return { provider, credentials, input: { model, prompt: body.prompt.trim(), aspectRatio: ratio.value } };
  } finally {
    // Release all parsed input references, including nested credentials; not physical memory erasure.
    if (isRecord(body)) {
      if (isRecord(body.credentials)) for (const key of Object.keys(body.credentials)) delete body.credentials[key];
      for (const key of Object.keys(body)) delete body[key];
    }
  }
}

export function createImageGeneration(options: ImageGenerationOptions = {}) {
  const router = Router();
  const providerFetch = options.fetch ?? globalThis.fetch;
  let windowStarted = Date.now(), requestsThisMinute = 0, active = 0;

  router.post('/image', async (request, response) => {
    let operation: ReturnType<typeof consumeRequest> | undefined;
    let reserved = false, timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const controller = new AbortController();
    const onDisconnect = () => { if (!response.writableEnded) controller.abort(); };
    response.on('close', onDisconnect);
    try {
      if (Object.keys(request.query).length) throw new ImageGenerationError('INVALID_REQUEST');
      if (!request.is('application/json')) {
        response.status(415).json({ error: { code: 'JSON_REQUIRED', message: 'Send an application/json request.' } });
        return;
      }
      operation = consumeRequest(request);
      if (Date.now() - windowStarted >= 60_000) { windowStarted = Date.now(); requestsThisMinute = 0; }
      // Only counters are retained. No credentials, prompts, images, account details, IPs, or job registry.
      if (requestsThisMinute >= (options.maxRequestsPerMinute ?? 20) || active >= (options.maxConcurrent ?? 4)) throw new ImageGenerationError('GENERATION_RATE_LIMITED', 60);
      requestsThisMinute += 1; active += 1; reserved = true;
      timer = setTimeout(() => { timedOut = true; controller.abort(); }, options.timeoutMs ?? 120_000);
      const image = await operation.provider.generateImage(operation.credentials, operation.input, {
        fetch: providerFetch, signal: controller.signal, pollIntervalMs: options.pollIntervalMs ?? 1500,
      });
      controller.signal.throwIfAborted();
      if (!response.destroyed) {
        response.setHeader('Content-Type', image.mime);
        response.setHeader('Content-Disposition', `attachment; filename="vexa-${operation.provider.id}-image.${image.extension}"`);
        response.send(image.bytes);
      }
    } catch (error: unknown) {
      if (response.destroyed) return;
      const code = timedOut ? 'GENERATION_TIMEOUT'
        : error instanceof ImageGenerationError ? error.code
          : error instanceof ProviderError && isImageErrorCode(error.code) ? error.code : 'GENERATION_FAILED';
      const detail = imageErrors[code];
      const retryAfter = error instanceof ImageGenerationError ? error.retryAfter : undefined;
      if (retryAfter) response.setHeader('Retry-After', String(retryAfter));
      response.status(detail.status).json({ error: { code, message: detail.message, ...(retryAfter ? { retryAfter } : {}) } });
    } finally {
      if (timer) clearTimeout(timer);
      response.off('close', onDisconnect);
      request.body = undefined;
      if (operation) { operation.credentials.apiKey = ''; operation.credentials.accountId = undefined; operation.input.prompt = ''; }
      operation = undefined;
      if (reserved) active -= 1;
    }
  });
  return router;
}
