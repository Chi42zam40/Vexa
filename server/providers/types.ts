import type { GeneratedImage, ImageContext, ImageInput } from '../image/types.js';

export type ProviderId = 'fal' | 'replicate' | 'cloudflare';
export interface ProviderCredentials { apiKey: string; accountId?: string }
export type ProviderFetch = typeof globalThis.fetch;
export interface CheckContext { fetch: ProviderFetch; signal: AbortSignal }
export interface ProviderCheck { check: string; message: string }
export interface ProviderAdapter {
  id: ProviderId;
  parseCredentials: (body: unknown) => ProviderCredentials;
  test: (credentials: ProviderCredentials, context: CheckContext) => Promise<ProviderCheck>;
  generateImage: (credentials: ProviderCredentials, input: ImageInput, context: ImageContext) => Promise<GeneratedImage>;
}

/** Only static, application-owned messages belong in this error. Never wrap an upstream error. */
export class ProviderError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
    this.name = 'ProviderError';
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
