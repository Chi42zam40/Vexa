import type { ProviderDefinition } from './types';

export const fal: ProviderDefinition = {
  id: 'fal', name: 'fal.ai', mark: 'f', description: 'One key. A world of creative models.',
  connection: {
    keyLabel: 'API key', placeholder: 'Paste your fal.ai API key', needsAccountId: false,
    instructions: 'Create a key in the fal.ai dashboard under the personal or team account you want to use. Paste the whole key, without the “Key” prefix. No account ID is needed.',
    permissions: 'The API preset is sufficient for this check and the intended model APIs. Do not create a FULL key just for Vexa.',
    testDescription: 'An authenticated pricing lookup. Model search is public, so we do not use it to claim a key is valid. No model is run and no pricing data is saved.',
    docsUrl: 'https://fal.ai/docs/platform-apis/v1/models/pricing',
    pricingUrl: 'https://fal.ai/pricing',
    keysUrl: 'https://fal.ai/dashboard/keys',
  },
};
