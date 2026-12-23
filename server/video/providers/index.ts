import { falVideo } from './fal.js';
import { replicateVideo } from './replicate.js';
import type { VideoAdapter } from '../types.js';
const adapters = { fal: falVideo, replicate: replicateVideo } as const;
export function getVideoProvider(id: string): VideoAdapter | undefined {
  return Object.hasOwn(adapters, id) ? adapters[id as keyof typeof adapters] : undefined;
}
