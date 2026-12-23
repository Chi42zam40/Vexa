import { cloudflare } from '../providers/cloudflare';
import { fal } from '../providers/fal';
import { replicate } from '../providers/replicate';
import type { ProviderDefinition, ProviderId } from '../providers/types';

export type { GenerationKind, Page, ProviderCredentials, ProviderId } from '../providers/types';

// Provider setup registry. Runtime model catalogs live only in shared/image-models.ts and shared/video-models.ts.
export const providers: Record<ProviderId, ProviderDefinition> = { fal, replicate, cloudflare };

export const inspirationPrompts = [
  'A liquid chrome sculpture floating above sun-kissed sand dunes, a dreamy pastel sky, soft morning light, surreal editorial photography, gentle film grain.',
  'A tiny glass greenhouse on a moss-covered island, surrounded by a perfectly still lake, misty morning light, cinematic photography, intricate botanical details.',
  'An orange retro-futuristic car on a winding coastal road, turquoise sea, sun-drenched Italian summer, shot on 35mm film, playful editorial art direction.',
  'An architectural study of a curved peach-colored staircase, warm sunlight and dramatic geometric shadows, minimalist composition, tactile plaster walls.',
];

export const videoPrompts = [
  'A slow cinematic orbit around a floating chrome sculpture above desert dunes. Soft morning light shifts across its mirrored surface as fine sand drifts in the breeze.',
  'The camera glides through a sunlit greenhouse filled with lush tropical plants. Leaves sway gently, and tiny golden dust particles float in the warm air.',
  'A wide shot of ocean waves washing over a black sand beach at dawn. The camera slowly pushes toward the glowing horizon, with subtle sea mist in the air.',
];
