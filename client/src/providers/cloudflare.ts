import type { ProviderDefinition } from './types';

export const cloudflare: ProviderDefinition = {
  id: 'cloudflare', name: 'Cloudflare Workers AI', mark: 'c', description: 'Image models, on the edge.',
  connection: {
    keyLabel: 'API token', placeholder: 'Paste your Cloudflare API token', needsAccountId: true,
    instructions: 'In Cloudflare, open Workers AI, then Use REST API. Create a scoped API token and copy the Account ID from the same account. User and account-owned API tokens are supported; Global API Keys and email authentication are not.',
    permissions: 'Scope the token to this account with Workers AI Read (or Workers AI Write). Model-list access alone does not prove inference access, billing readiness, or every model permission.',
    testDescription: 'An account-scoped Workers AI model search with one result. This checks the token and Account ID together, without running an AI model.',
    docsUrl: 'https://developers.cloudflare.com/api/ai/models/methods/list/',
    pricingUrl: 'https://developers.cloudflare.com/workers-ai/platform/pricing/',
    keysUrl: 'https://dash.cloudflare.com/profile/api-tokens',
  },
};
