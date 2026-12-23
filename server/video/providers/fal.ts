import { VideoGenerationError } from '../../../shared/video-errors.js';
import { isVideoJobId, type FalVideoModel, type VideoJobUpdate } from '../../../shared/video-models.js';
import { isRecord } from '../../providers/types.js';
import { videoProviderJson } from '../http.js';
import { downloadVideo } from '../media.js';
import type { VideoAdapter, VideoJobInput } from '../types.js';

function model(input: { model: VideoJobInput['model'] }): FalVideoModel {
  if (input.model.provider !== 'fal') throw new VideoGenerationError('INVALID_MODEL');
  return input.model;
}
function state(data: unknown, id?: string): VideoJobUpdate {
  if (!isRecord(data) || (!id && !isVideoJobId(data.request_id)) || (id && data.request_id !== undefined && data.request_id !== id)) throw new VideoGenerationError('INVALID_PROVIDER_RESPONSE');
  const jobId = id ?? data.request_id as string;
  const statuses = { IN_QUEUE: 'queued', IN_PROGRESS: 'processing', COMPLETED: 'succeeded' } as const;
  const status = data.status === undefined && !id ? 'queued'
    : typeof data.status === 'string' && Object.hasOwn(statuses, data.status) ? statuses[data.status as keyof typeof statuses] : undefined;
  if (!status) throw new VideoGenerationError('INVALID_PROVIDER_RESPONSE');
  if (data.error || data.error_type) return { id: jobId, status: data.error_type === 'request_cancelled' || data.error_type === 'request_canceled' ? 'canceled' : 'failed' };
  const position = typeof data.queue_position === 'number' && Number.isInteger(data.queue_position) && data.queue_position >= 0 && data.queue_position <= 1_000_000 ? data.queue_position : undefined;
  return { id: jobId, status, ...(status === 'queued' && position !== undefined ? { queuePosition: position } : {}) };
}
function queueUrl(input: VideoJobInput) { return `https://queue.fal.run/${model(input).queueRoot}/requests/${input.jobId}`; }
const headers = (key: string) => ({ Authorization: `Key ${key}`, Accept: 'application/json' });

/** Raw documented queue calls: one create POST, then read-only status/result GETs. No SDK retries/logs. */
export const falVideo: VideoAdapter = {
  id: 'fal',
  async submit(credentials, input, context) {
    const selected = model(input);
    const endpoint = input.startingImage ? selected.imageEndpoint : selected.textEndpoint;
    return state(await videoProviderJson('fal', `https://queue.fal.run/${endpoint}`, {
      method: 'POST', headers: { ...headers(credentials.apiKey), 'Content-Type': 'application/json', 'X-Fal-No-Retry': '1', 'X-Fal-Store-IO': '0', 'X-Fal-Request-Start-Timeout': '600' },
      body: JSON.stringify({ ...selected.defaults, prompt: input.prompt, duration: String(input.duration),
        ...(input.startingImage ? { [selected.imageField]: input.startingImage } : { aspect_ratio: input.aspectRatio }),
      }),
    }, context));
  },
  async status(credentials, input, context) {
    // Queue status/result URLs use owner/app only, never the text/image endpoint suffix.
    return state(await videoProviderJson('fal', `${queueUrl(input)}/status`, { method: 'GET', headers: headers(credentials.apiKey) }, context), input.jobId);
  },
  async output(credentials, input, context) {
    const current = await falVideo.status(credentials, input, context);
    if (current.status === 'failed') throw new VideoGenerationError('JOB_FAILED');
    if (current.status === 'canceled') throw new VideoGenerationError('JOB_CANCELED');
    if (current.status !== 'succeeded') throw new VideoGenerationError('JOB_NOT_READY');
    const data = await videoProviderJson('fal', queueUrl(input), { method: 'GET', headers: headers(credentials.apiKey) }, context);
    if (!isRecord(data) || data.error || data.error_type || !isRecord(data.video)) throw new VideoGenerationError('INVALID_VIDEO');
    return downloadVideo(data.video.url, 'fal', context);
  },
};
