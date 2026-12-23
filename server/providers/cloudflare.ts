import { ImageGenerationError } from '../../shared/image-errors.js';
import { findImageRatio } from '../../shared/image-models.js';
import { providerFailure, providerJson } from '../image/http.js';
import { base64Image } from '../image/media.js';
import { parseCredentials } from './credentials.js';
import { getProviderJson } from './http.js';
import { isRecord, ProviderError, type ProviderAdapter } from './types.js';

/** Official docs reviewed 2026-12-23:
 * https://developers.cloudflare.com/api/ai/models/methods/list/
 * https://developers.cloudflare.com/workers-ai/get-started/rest-api/
 * Account-scoped model search checks both token access and the supplied Account ID.
 * Works with user/account API tokens; no global key, email, or user-token verification API.
 */
export const cloudflareProvider: ProviderAdapter = {
  id: 'cloudflare',
  parseCredentials: (body) => parseCredentials(body, true),
  async generateImage(credentials, input, context) {
    const ratio = findImageRatio(input.aspectRatio)!;
    // FLUX Schnell's schema explicitly forbids width/height/seed. Lucid Origin accepts dimensions.
    const modelInput = input.model.sizing === 'fixed'
      ? { prompt: input.prompt, steps: input.model.steps }
      : { prompt: input.prompt, width: ratio.width, height: ratio.height, num_steps: input.model.steps };
    const data = await providerJson('cloudflare', `https://api.cloudflare.com/client/v4/accounts/${credentials.accountId}/ai/run/${input.model.id}`, {
      method: 'POST', headers: { Authorization: `Bearer ${credentials.apiKey}`, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(modelInput),
    }, context);
    if (!isRecord(data)) throw new ImageGenerationError('INVALID_IMAGE');
    if (data.success === false || (Array.isArray(data.errors) && data.errors.length)) throw providerFailure('cloudflare', 502, data);
    if (data.success !== true || !Array.isArray(data.errors) || data.errors.length || !isRecord(data.result)) throw new ImageGenerationError('INVALID_IMAGE');
    return base64Image(data.result.image);
  },
  async test(credentials, context) {
    const data = await getProviderJson(
      `https://api.cloudflare.com/client/v4/accounts/${credentials.accountId}/ai/models/search?per_page=1`,
      `Bearer ${credentials.apiKey}`, context,
    );
    if (!isRecord(data) || data.success !== true || !Array.isArray(data.result)
        || !Array.isArray(data.errors) || data.errors.length !== 0) {
      throw new ProviderError(502, 'PROVIDER_CHECK_FAILED', 'Cloudflare did not confirm model-list access. Check the API token, Account ID, and Workers AI permissions.');
    }
    return { check: 'account-model-search', message: 'Cloudflare accepted the token and Account ID for Workers AI model search. No inference was run.' };
  },
};
