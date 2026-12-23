import { ImageGenerationError } from '../../shared/image-errors.js';
import { findImageRatio } from '../../shared/image-models.js';
import { providerJson } from '../image/http.js';
import { imageSource } from '../image/media.js';
import { parseCredentials } from './credentials.js';
import { getProviderJson } from './http.js';
import { isRecord, ProviderError, type ProviderAdapter } from './types.js';

/** Official docs reviewed 2026-12-23:
 * https://fal.ai/docs/platform-apis/v1/models/pricing
 * https://fal.ai/docs/api-reference/platform-apis/authentication
 * Model search is public, so it MUST NOT be used to claim a key is valid.
 * Pricing requires authentication, no elevated permission, and does not run a model.
 */
export const falProvider: ProviderAdapter = {
  id: 'fal',
  parseCredentials: (body) => parseCredentials(body),
  async generateImage(credentials, input, context) {
    // Documented direct inference. One POST, no queue, SDK retries, or credential globals.
    const ratio = findImageRatio(input.aspectRatio)!;
    const data = await providerJson('fal', `https://fal.run/${input.model.id}`, {
      method: 'POST',
      headers: {
        Authorization: `Key ${credentials.apiKey}`, Accept: 'application/json', 'Content-Type': 'application/json',
        'X-Fal-No-Retry': '1', 'X-Fal-Store-IO': '0', 'X-Fal-Request-Start-Timeout': '60',
      },
      body: JSON.stringify({
        prompt: input.prompt, image_size: { width: ratio.width, height: ratio.height },
        num_inference_steps: input.model.steps, num_images: 1, output_format: 'png',
        enable_safety_checker: true, sync_mode: true,
      }),
    }, context);
    if (!isRecord(data)) throw new ImageGenerationError('INVALID_IMAGE');
    if (Array.isArray(data.has_nsfw_concepts) && data.has_nsfw_concepts.some((flag) => flag === true)) throw new ImageGenerationError('CONTENT_BLOCKED');
    if (data.error || data.error_type || !Array.isArray(data.images) || data.images.length !== 1 || !isRecord(data.images[0])) throw new ImageGenerationError('INVALID_IMAGE');
    return imageSource(data.images[0].url, 'fal', context);
  },
  async test(credentials, context) {
    const data = await getProviderJson(
      'https://api.fal.ai/v1/models/pricing?endpoint_id=fal-ai%2Fflux%2Fdev',
      `Key ${credentials.apiKey}`, context,
    );
    if (!isRecord(data) || !Array.isArray(data.prices) || data.error) {
      throw new ProviderError(502, 'INVALID_PROVIDER_RESPONSE', 'fal.ai did not confirm the authenticated pricing check. No model was run.');
    }
    // Deliberately discard all pricing/account data.
    return { check: 'authenticated-pricing', message: 'fal.ai accepted the key for an authenticated pricing lookup. No model was run.' };
  },
};
