/** Sole runtime video catalog. Current official schemas reviewed 2026-12-23.
 * Provider capability is derived from this allowlist, never inferred from image support.
 * A model entry pairs text-to-video and optional starting-image input without extra billable calls.
 */
export type VideoProvider = 'fal' | 'replicate';
export const videoRatios = [
  { value: '16:9', label: 'Landscape', shape: 'landscape' },
  { value: '9:16', label: 'Portrait', shape: 'portrait' },
  { value: '1:1', label: 'Square', shape: 'square' },
] as const;
export type VideoRatio = typeof videoRatios[number]['value'];
interface VideoModelBase {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly durations: readonly number[];
  readonly defaultDuration: number;
  readonly ratios: readonly VideoRatio[];
  readonly startingImage: 'optional';
  readonly defaults: Readonly<Record<string, string | boolean | number>>;
  readonly docsUrl: string;
  readonly imageDocsUrl: string;
}
export interface FalVideoModel extends VideoModelBase {
  readonly provider: 'fal';
  readonly textEndpoint: string;
  readonly imageEndpoint: string;
  readonly imageField: 'image_url' | 'start_image_url';
  readonly queueRoot: string;
}
export interface ReplicateVideoModel extends VideoModelBase { readonly provider: 'replicate' }
export type VideoModel = FalVideoModel | ReplicateVideoModel;
export const videoModels: readonly VideoModel[] = [
  {
    id: 'fal-ai/kling-video/v2.5-turbo/pro', provider: 'fal', name: 'Kling 2.5 Turbo Pro',
    description: 'Fluid motion from a prompt or a first frame. Silent video.',
    durations: [5, 10], defaultDuration: 5, ratios: ['16:9', '9:16', '1:1'], startingImage: 'optional',
    textEndpoint: 'fal-ai/kling-video/v2.5-turbo/pro/text-to-video',
    imageEndpoint: 'fal-ai/kling-video/v2.5-turbo/pro/image-to-video', imageField: 'image_url',
    queueRoot: 'fal-ai/kling-video', defaults: { enable_safety_checker: true },
    docsUrl: 'https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/pro/text-to-video/api',
    imageDocsUrl: 'https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/pro/image-to-video/api',
  },
  {
    id: 'fal-ai/kling-video/v3/standard', provider: 'fal', name: 'Kling 3.0 Standard',
    description: 'More duration choices and consistent motion. Audio is off.',
    durations: [3, 5, 10, 15], defaultDuration: 5, ratios: ['16:9', '9:16', '1:1'], startingImage: 'optional',
    textEndpoint: 'fal-ai/kling-video/v3/standard/text-to-video',
    imageEndpoint: 'fal-ai/kling-video/v3/standard/image-to-video', imageField: 'start_image_url',
    queueRoot: 'fal-ai/kling-video', defaults: { enable_safety_checker: true, generate_audio: false },
    docsUrl: 'https://fal.ai/models/fal-ai/kling-video/v3/standard/text-to-video/api',
    imageDocsUrl: 'https://fal.ai/models/fal-ai/kling-video/v3/standard/image-to-video/api',
  },
  {
    id: 'kwaivgi/kling-v2.5-turbo-pro', provider: 'replicate', name: 'Kling 2.5 Turbo Pro',
    description: 'Fluid motion from a prompt or a first frame. Silent video.',
    durations: [5, 10], defaultDuration: 5, ratios: ['16:9', '9:16', '1:1'], startingImage: 'optional', defaults: {},
    docsUrl: 'https://replicate.com/kwaivgi/kling-v2.5-turbo-pro/api/schema',
    imageDocsUrl: 'https://replicate.com/kwaivgi/kling-v2.5-turbo-pro/api/schema',
  },
  {
    id: 'kwaivgi/kling-v3-video', provider: 'replicate', name: 'Kling 3.0 Standard',
    description: '720p video with more duration choices. Audio is off.',
    durations: [3, 5, 10, 15], defaultDuration: 5, ratios: ['16:9', '9:16', '1:1'], startingImage: 'optional',
    defaults: { mode: 'standard', generate_audio: false },
    docsUrl: 'https://replicate.com/kwaivgi/kling-v3-video/api/schema',
    imageDocsUrl: 'https://replicate.com/kwaivgi/kling-v3-video/api/schema',
  },
];
export const videoProviders: readonly VideoProvider[] = [...new Set(videoModels.map((model) => model.provider))];
export function isVideoProvider(value: unknown): value is VideoProvider {
  return typeof value === 'string' && videoProviders.some((provider) => provider === value);
}
export function videoModelsForProvider(provider: string): readonly VideoModel[] { return videoModels.filter((model) => model.provider === provider); }
export function findVideoModel(provider: string, id: unknown): VideoModel | undefined { return videoModels.find((model) => model.provider === provider && model.id === id); }
export function isVideoRatio(value: unknown): value is VideoRatio { return videoRatios.some((ratio) => ratio.value === value); }
export function isVideoJobId(value: unknown): value is string { return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value); }
export const videoJobStatuses = ['queued', 'processing', 'succeeded', 'failed', 'canceled'] as const;
export type VideoJobStatus = typeof videoJobStatuses[number];
export interface VideoJobUpdate { id: string; status: VideoJobStatus; queuePosition?: number }
export const MAX_START_IMAGE_BYTES = 1024 * 1024;
export const MIN_START_IMAGE_EDGE = 300;
export const MAX_START_IMAGE_EDGE = 4096;
export const MAX_VIDEO_BYTES = 64 * 1024 * 1024;
export const VIDEO_POLL_INTERVAL_MS = 5000;
export const VIDEO_WAIT_LIMIT_MS = 30 * 60 * 1000;
