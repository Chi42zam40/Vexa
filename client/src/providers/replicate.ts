import type { ProviderDefinition } from './types';

export const replicate: ProviderDefinition = {
  id: 'replicate', name: 'Replicate', mark: 'r', description: 'An open world of image and video models.',
  connection: {
    keyLabel: 'API token', placeholder: 'Paste your Replicate API token', needsAccountId: false,
    instructions: 'Create a token in Replicate’s API tokens page for your user or organization. Paste only the token, without “Bearer”. No username or organization ID is needed.',
    permissions: 'Use a token for the Replicate account you intend to use. The token identifies that account automatically.',
    testDescription: 'A read-only request to the authenticated account endpoint. No prediction is created and account profile details are discarded.',
    docsUrl: 'https://replicate.com/docs/reference/http#account.get',
    pricingUrl: 'https://replicate.com/pricing',
    keysUrl: 'https://replicate.com/account/api-tokens',
  },
};
