import { ImageGenerationError } from '../../shared/image-errors.js';
import { providerJson, waitForPoll } from '../image/http.js';
import { imageSource } from '../image/media.js';
import { parseCredentials } from './credentials.js';
import { getProviderJson } from './http.js';
import { isRecord, ProviderError, type ProviderAdapter } from './types.js';

/** https://replicate.com/docs/reference/http#account.get — reviewed 2026-12-23. */
export const replicateProvider: ProviderAdapter = {
  id: 'replicate',
  parseCredentials: (body) => parseCredentials(body),
  async generateImage(credentials, input, context) {
    const headers = { Authorization: `Bearer ${credentials.apiKey}`, Accept: 'application/json' };
    // Only this one POST can create/bill a prediction. GET polling never resubmits it.
    let data = await providerJson('replicate', `https://api.replicate.com/v1/models/${input.model.id}/predictions`, {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'wait=10', 'Cancel-After': '110s' },
      body: JSON.stringify({ input: {
        prompt: input.prompt, aspect_ratio: input.aspectRatio, num_outputs: 1,
        num_inference_steps: input.model.steps, output_format: 'png', disable_safety_checker: false,
      } }),
    }, context);
    let predictionId: string | undefined;
    for (let poll = 0; poll < 100; poll += 1) {
      if (!isRecord(data) || typeof data.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(data.id)
          || (predictionId && data.id !== predictionId) || (data.model !== undefined && data.model !== input.model.id)) throw new ImageGenerationError('INVALID_IMAGE');
      predictionId = data.id;
      if (data.data_removed === true) throw new ImageGenerationError('OUTPUT_UNAVAILABLE');
      if (data.status === 'failed' || data.error) throw new ImageGenerationError('GENERATION_FAILED');
      if (data.status === 'canceled' || data.status === 'aborted') throw new ImageGenerationError('GENERATION_CANCELED');
      if (data.status !== 'starting' && data.status !== 'processing' && data.status !== 'succeeded') throw new ImageGenerationError('INVALID_IMAGE');
      // Sync file output may be complete while status is still "processing" (official API contract).
      if ((data.status === 'succeeded' || data.status === 'processing') && Array.isArray(data.output) && data.output.length === 1) {
        return imageSource(data.output[0], 'replicate', context);
      }
      if (data.status === 'succeeded') throw new ImageGenerationError('INVALID_IMAGE');
      await waitForPoll(context.pollIntervalMs, context.signal);
      // Rebuild the fixed API URL from a validated ID. Never follow urls.get/Location from a response.
      data = await providerJson('replicate', `https://api.replicate.com/v1/predictions/${predictionId}`, { method: 'GET', headers }, context);
    }
    throw new ImageGenerationError('GENERATION_TIMEOUT');
  },
  async test(credentials, context) {
    const data = await getProviderJson('https://api.replicate.com/v1/account', `Bearer ${credentials.apiKey}`, context);
    if (!isRecord(data) || typeof data.username !== 'string' || !data.username.trim()
        || (data.type !== 'user' && data.type !== 'organization')) {
      throw new ProviderError(502, 'INVALID_PROVIDER_RESPONSE', 'Replicate did not return a valid authenticated account. No prediction was created.');
    }
    // Do not relay the username, organization, or other account data.
    return { check: 'authenticated-account', message: 'Replicate accepted the token for its account endpoint. No prediction was created.' };
  },
};
