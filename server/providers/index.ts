import { cloudflareProvider } from './cloudflare.js';
import { falProvider } from './fal.js';
import { replicateProvider } from './replicate.js';
import type { ProviderAdapter, ProviderId } from './types.js';

const adapters: Record<ProviderId, ProviderAdapter> = {
  fal: falProvider,
  replicate: replicateProvider,
  cloudflare: cloudflareProvider,
};

export function getProvider(id: string): ProviderAdapter | undefined {
  return Object.hasOwn(adapters, id) ? adapters[id as ProviderId] : undefined;
}
