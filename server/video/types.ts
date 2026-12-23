import type { VideoJobUpdate, VideoModel, VideoProvider, VideoRatio } from '../../shared/video-models.js';
import type { ProviderCredentials, ProviderFetch } from '../providers/types.js';
export interface VideoContext { fetch: ProviderFetch; signal: AbortSignal }
export interface VideoInput { model: VideoModel; prompt: string; duration: number; aspectRatio: VideoRatio | 'source'; startingImage?: string }
export interface VideoJobInput { model: VideoModel; jobId: string }
export interface VideoAdapter {
  id: VideoProvider;
  submit(credentials: ProviderCredentials, input: VideoInput, context: VideoContext): Promise<VideoJobUpdate>;
  status(credentials: ProviderCredentials, input: VideoJobInput, context: VideoContext): Promise<VideoJobUpdate>;
  output(credentials: ProviderCredentials, input: VideoJobInput, context: VideoContext): Promise<Buffer>;
}
