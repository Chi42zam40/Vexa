import { VideoGenerationError } from '../../../shared/video-errors.js';
import { isVideoJobId, type VideoJobUpdate, type VideoModel } from '../../../shared/video-models.js';
import { isRecord } from '../../providers/types.js';
import { videoProviderJson } from '../http.js';
import { downloadVideo } from '../media.js';
import type { VideoAdapter } from '../types.js';

function prediction(data: unknown, model: VideoModel, expectedId?: string): { update: VideoJobUpdate; output: unknown } {
  if (!isRecord(data) || !isVideoJobId(data.id) || (expectedId && data.id !== expectedId)
      || (data.model !== undefined && data.model !== model.id)) throw new VideoGenerationError('INVALID_PROVIDER_RESPONSE');
  if (data.data_removed === true) throw new VideoGenerationError('OUTPUT_UNAVAILABLE');
  const statuses = { starting: 'queued', processing: 'processing', succeeded: 'succeeded', failed: 'failed', canceled: 'canceled', aborted: 'canceled' } as const;
  if (typeof data.status !== 'string' || !Object.hasOwn(statuses, data.status)) throw new VideoGenerationError('INVALID_PROVIDER_RESPONSE');
  return { update: { id: data.id, status: data.error ? 'failed' : statuses[data.status as keyof typeof statuses] }, output: data.output };
}
const headers = (key: string) => ({ Authorization: `Bearer ${key}`, Accept: 'application/json' });
const url = (id: string) => `https://api.replicate.com/v1/predictions/${id}`;

export const replicateVideo: VideoAdapter = {
  id: 'replicate',
  async submit(credentials, input, context) {
    const data = await videoProviderJson('replicate', `https://api.replicate.com/v1/models/${input.model.id}/predictions`, {
      method: 'POST', headers: { ...headers(credentials.apiKey), 'Content-Type': 'application/json', 'Cancel-After': '1800s' },
      // Async mode: no Prefer: wait, duplicate create, webhook, or provider URL from the caller.
      body: JSON.stringify({ input: { ...input.model.defaults, prompt: input.prompt, duration: input.duration,
        ...(input.startingImage ? { start_image: input.startingImage } : { aspect_ratio: input.aspectRatio }),
      } }),
    }, context);
    return prediction(data, input.model).update;
  },
  async status(credentials, input, context) {
    return prediction(await videoProviderJson('replicate', url(input.jobId), { method: 'GET', headers: headers(credentials.apiKey) }, context), input.model, input.jobId).update;
  },
  async output(credentials, input, context) {
    const { update, output } = prediction(await videoProviderJson('replicate', url(input.jobId), { method: 'GET', headers: headers(credentials.apiKey) }, context), input.model, input.jobId);
    if (update.status === 'failed') throw new VideoGenerationError('JOB_FAILED');
    if (update.status === 'canceled') throw new VideoGenerationError('JOB_CANCELED');
    if (update.status !== 'succeeded') throw new VideoGenerationError('JOB_NOT_READY');
    return downloadVideo(output, 'replicate', context);
  },
};
