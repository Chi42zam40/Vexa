import type { ImageModel, ImageRatio } from '../../shared/image-models.js';

export interface ImageInput { model: ImageModel; prompt: string; aspectRatio: ImageRatio }
export interface ImageContext { fetch: typeof globalThis.fetch; signal: AbortSignal; pollIntervalMs: number }
export interface GeneratedImage { bytes: Buffer; mime: 'image/png' | 'image/jpeg' | 'image/webp'; extension: 'png' | 'jpg' | 'webp' }
