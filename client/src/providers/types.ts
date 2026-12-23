export const providerIds = ['fal', 'replicate', 'cloudflare'] as const;
export type ProviderId = typeof providerIds[number];
export type GenerationKind = 'image' | 'video';
export type Page = GenerationKind | 'gallery' | 'settings';
export interface ProviderCredentials { apiKey: string; accountId?: string }
export interface ProviderDefinition {
  id: ProviderId;
  name: string;
  mark: string;
  description: string;
  connection: {
    keyLabel: string;
    placeholder: string;
    needsAccountId: boolean;
    instructions: string;
    permissions: string;
    testDescription: string;
    docsUrl: string;
    keysUrl: string;
    pricingUrl: string;
  };
}

export function isProviderId(value: unknown): value is ProviderId {
  return typeof value === 'string' && (providerIds as readonly string[]).includes(value);
}

/** Client-side ergonomics only; the proxy validates the same constraints independently. */
export function credentialError(provider: ProviderId, credentials: ProviderCredentials): string | null {
  const key = credentials.apiKey.trim();
  if (!key || key.length > 2048 || !/^[\x21-\x7e]+$/.test(key)) {
    return 'Enter the key or token without spaces, line breaks, or an Authorization prefix (maximum 2,048 characters).';
  }
  if (provider === 'cloudflare' && !/^[a-f0-9]{32}$/i.test(credentials.accountId?.trim() ?? '')) {
    return 'Enter your 32-character hexadecimal Cloudflare Account ID, not a Zone ID.';
  }
  return null;
}

export function normalizeCredentials(provider: ProviderId, credentials: ProviderCredentials): ProviderCredentials {
  return {
    apiKey: credentials.apiKey.trim(),
    ...(provider === 'cloudflare' ? { accountId: credentials.accountId?.trim().toLowerCase() ?? '' } : {}),
  };
}
