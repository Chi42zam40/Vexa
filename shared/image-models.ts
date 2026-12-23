/** The single image-model allowlist, shared by the picker and server validation/adapters.
 * Official schemas reviewed 2026-12-23; model-specific source links are kept beside each entry.
 * Adding a model here requires checking its schema and the matching provider adapter.
 */
export type ImageProvider = 'fal' | 'replicate' | 'cloudflare';
export const imageRatios = [
  { value: '1:1', label: 'Square', shape: 'square', width: 1024, height: 1024 },
  { value: '4:5', label: 'Portrait', shape: 'portrait', width: 768, height: 960 },
  { value: '16:9', label: 'Landscape', shape: 'landscape', width: 1024, height: 576 },
] as const;
export type ImageRatio = typeof imageRatios[number]['value'];
export interface ImageModel {
  readonly id: string;
  readonly provider: ImageProvider;
  readonly name: string;
  readonly description: string;
  readonly ratios: readonly ImageRatio[];
  readonly sizing: 'dimensions' | 'aspect-ratio' | 'fixed';
  readonly steps: number;
  readonly docsUrl: string;
}
export const imageModels: readonly ImageModel[] = [
  {
    id: 'fal-ai/flux/schnell', provider: 'fal', name: 'FLUX.1 Schnell',
    description: 'Fast explorations, with four inference steps.',
    ratios: ['1:1', '4:5', '16:9'], sizing: 'dimensions', steps: 4,
    docsUrl: 'https://fal.ai/models/fal-ai/flux/schnell/api',
  },
  {
    id: 'fal-ai/flux/dev', provider: 'fal', name: 'FLUX.1 Dev',
    description: 'More detail, with 28 inference steps.',
    ratios: ['1:1', '4:5', '16:9'], sizing: 'dimensions', steps: 28,
    docsUrl: 'https://fal.ai/models/fal-ai/flux/dev/api',
  },
  {
    id: 'black-forest-labs/flux-schnell', provider: 'replicate', name: 'FLUX.1 Schnell',
    description: 'Fast explorations, with four inference steps.',
    ratios: ['1:1', '4:5', '16:9'], sizing: 'aspect-ratio', steps: 4,
    docsUrl: 'https://replicate.com/black-forest-labs/flux-schnell/api/schema',
  },
  {
    id: 'black-forest-labs/flux-dev', provider: 'replicate', name: 'FLUX.1 Dev',
    description: 'More detail, with 28 inference steps.',
    ratios: ['1:1', '4:5', '16:9'], sizing: 'aspect-ratio', steps: 28,
    docsUrl: 'https://replicate.com/black-forest-labs/flux-dev/api/schema',
  },
  {
    id: '@cf/black-forest-labs/flux-1-schnell', provider: 'cloudflare', name: 'FLUX.1 Schnell',
    description: 'Fast square images. This API does not accept width or height.',
    ratios: ['1:1'], sizing: 'fixed', steps: 4,
    docsUrl: 'https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/',
  },
  {
    id: '@cf/leonardo/lucid-origin', provider: 'cloudflare', name: 'Lucid Origin',
    description: 'Flexible compositions, with 20 inference steps.',
    ratios: ['1:1', '4:5', '16:9'], sizing: 'dimensions', steps: 20,
    docsUrl: 'https://developers.cloudflare.com/workers-ai/models/lucid-origin/',
  },
];

export function modelsForProvider(provider: string): readonly ImageModel[] {
  return imageModels.filter((model) => model.provider === provider);
}
export function findImageModel(provider: string, id: unknown): ImageModel | undefined {
  return imageModels.find((model) => model.provider === provider && model.id === id);
}
export function findImageRatio(value: unknown) {
  return imageRatios.find((ratio) => ratio.value === value);
}

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
