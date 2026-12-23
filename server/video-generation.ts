import { Router, type Request } from 'express';
import { isVideoErrorCode, VideoGenerationError, videoErrors } from '../shared/video-errors.js';
import { findVideoModel, isVideoJobId, isVideoRatio } from '../shared/video-models.js';
import { getProvider } from './providers/index.js';
import { isRecord, ProviderError, type ProviderCredentials, type ProviderFetch } from './providers/types.js';
import { validateStartingImage } from './video/media.js';
import { getVideoProvider } from './video/providers/index.js';
import type { VideoAdapter, VideoInput, VideoJobInput } from './video/types.js';

type Action = 'submit' | 'status' | 'output';
export interface VideoGenerationOptions {
  fetch?: ProviderFetch;
  timeoutMs?: number;
  outputTimeoutMs?: number;
  maxSubmissionsPerMinute?: number;
  maxChecksPerMinute?: number;
  maxOutputsPerMinute?: number;
  maxConcurrent?: number;
}
interface Operation { adapter: VideoAdapter; credentials: ProviderCredentials; input?: VideoInput; job?: VideoJobInput }
function consume(request: Request, action: Action): Operation {
  const body: unknown = request.body;
  request.body = undefined;
  try {
    const fields = action === 'submit' ? ['provider', 'model', 'prompt', 'duration', 'aspectRatio', 'startingImage', 'credentials'] : ['provider', 'model', 'jobId', 'credentials'];
    if (!isRecord(body) || Object.keys(body).some((key) => !fields.includes(key))) throw new VideoGenerationError('INVALID_REQUEST');
    const adapter = typeof body.provider === 'string' ? getVideoProvider(body.provider) : undefined;
    if (!adapter) throw new VideoGenerationError('INVALID_PROVIDER');
    const model = findVideoModel(adapter.id, body.model);
    if (!model) throw new VideoGenerationError('INVALID_MODEL');
    let input: VideoInput | undefined, job: VideoJobInput | undefined;
    if (action === 'submit') {
      if (typeof body.prompt !== 'string' || !body.prompt.trim() || body.prompt.length > 2000) throw new VideoGenerationError('INVALID_PROMPT');
      if (typeof body.duration !== 'number' || !model.durations.includes(body.duration)) throw new VideoGenerationError('INVALID_DURATION');
      const startingImage = body.startingImage !== undefined ? validateStartingImage(body.startingImage) : undefined;
      if (startingImage ? body.aspectRatio !== 'source' : !isVideoRatio(body.aspectRatio) || !model.ratios.includes(body.aspectRatio)) throw new VideoGenerationError('INVALID_ASPECT_RATIO');
      input = { model, prompt: body.prompt.trim(), duration: body.duration, aspectRatio: body.aspectRatio as VideoInput['aspectRatio'], ...(startingImage ? { startingImage } : {}) };
    } else {
      if (!isVideoJobId(body.jobId)) throw new VideoGenerationError('INVALID_JOB');
      job = { model, jobId: body.jobId };
    }
    const credentials = getProvider(adapter.id)!.parseCredentials(body.credentials);
    return { adapter, credentials, input, job };
  } finally {
    if (isRecord(body)) {
      if (isRecord(body.credentials)) for (const key of Object.keys(body.credentials)) delete body.credentials[key];
      for (const key of Object.keys(body)) delete body[key];
    }
  }
}

/** Stateless job protocol. Each short status/output call supplies credentials anew.
 * No credential/job/prompt/image registry, webhook, database, disk, log, or background worker.
 */
export function createVideoGeneration(options: VideoGenerationOptions = {}) {
  const router = Router();
  const fetch = options.fetch ?? globalThis.fetch;
  let active = 0;
  const windows = { submit: { started: Date.now(), count: 0 }, status: { started: Date.now(), count: 0 }, output: { started: Date.now(), count: 0 } };
  const limits = { submit: options.maxSubmissionsPerMinute ?? 10, status: options.maxChecksPerMinute ?? 240, output: options.maxOutputsPerMinute ?? 20 };
  for (const [path, action] of [['/video', 'submit'], ['/video/status', 'status'], ['/video/output', 'output']] as const) {
    router.post(path, async (request, response) => {
      let operation: Operation | undefined, reserved = false, timedOut = false;
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const onDisconnect = () => { if (!response.writableEnded) controller.abort(); };
      response.on('close', onDisconnect);
      try {
        if (Object.keys(request.query).length) throw new VideoGenerationError('INVALID_REQUEST');
        if (!request.is('application/json')) { response.status(415).json({ error: { code: 'JSON_REQUIRED', message: 'Send an application/json request.' } }); return; }
        operation = consume(request, action);
        const window = windows[action];
        if (Date.now() - window.started >= 60_000) { window.started = Date.now(); window.count = 0; }
        if (active >= (options.maxConcurrent ?? 4) || window.count >= limits[action]) throw new VideoGenerationError('STUDIO_BUSY', 60);
        window.count += 1; active += 1; reserved = true;
        timer = setTimeout(() => { timedOut = true; controller.abort(); }, action === 'output' ? options.outputTimeoutMs ?? 90_000 : options.timeoutMs ?? 20_000);
        const context = { fetch, signal: controller.signal };
        if (action === 'output') {
          const bytes = await operation.adapter.output(operation.credentials, operation.job!, context);
          controller.signal.throwIfAborted();
          if (!response.destroyed) {
            response.setHeader('Content-Type', 'video/mp4');
            response.setHeader('Content-Disposition', `attachment; filename="vexa-${operation.adapter.id}-video.mp4"`);
            response.send(bytes);
          }
        } else {
          const job = action === 'submit' ? await operation.adapter.submit(operation.credentials, operation.input!, context) : await operation.adapter.status(operation.credentials, operation.job!, context);
          controller.signal.throwIfAborted();
          if (!response.destroyed) response.status(action === 'submit' ? 202 : 200).json({ job });
        }
      } catch (error) {
        if (response.destroyed) return;
        const code = timedOut ? 'REQUEST_TIMEOUT' : error instanceof VideoGenerationError ? error.code
          : error instanceof ProviderError && isVideoErrorCode(error.code) ? error.code : 'INVALID_PROVIDER_RESPONSE';
        const retry = error instanceof VideoGenerationError ? error.retryAfter : undefined;
        if (retry) response.setHeader('Retry-After', String(retry));
        response.status(videoErrors[code].status).json({ error: { code, message: videoErrors[code].message } });
      } finally {
        if (timer) clearTimeout(timer);
        response.off('close', onDisconnect); request.body = undefined;
        if (operation) {
          operation.credentials.apiKey = ''; operation.credentials.accountId = undefined;
          if (operation.input) { operation.input.prompt = ''; operation.input.startingImage = undefined; }
        }
        operation = undefined;
        if (reserved) active -= 1;
      }
    });
  }
  return router;
}
