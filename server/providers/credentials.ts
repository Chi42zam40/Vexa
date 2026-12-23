import { isRecord, ProviderError, type ProviderCredentials } from './types.js';

/** Treat tokens as opaque. Reject whitespace/control characters, not provider-specific prefixes. */
export function parseCredentials(body: unknown, needsAccountId = false): ProviderCredentials {
  const allowed = needsAccountId ? ['apiKey', 'accountId'] : ['apiKey'];
  if (!isRecord(body) || Object.keys(body).some((key) => !allowed.includes(key))) {
    throw new ProviderError(400, 'INVALID_CREDENTIALS', 'Send only the key and the account details this provider requires.');
  }
  const apiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  if (!apiKey || apiKey.length > 2048 || !/^[\x21-\x7e]+$/.test(apiKey)) {
    throw new ProviderError(400, 'INVALID_KEY', 'Enter a key or token of up to 2,048 characters, without spaces, line breaks, or an Authorization prefix.');
  }
  if (!needsAccountId) return { apiKey };

  const accountId = typeof body.accountId === 'string' ? body.accountId.trim().toLowerCase() : '';
  if (!/^[a-f0-9]{32}$/.test(accountId)) {
    throw new ProviderError(400, 'INVALID_ACCOUNT_ID', 'Cloudflare needs a 32-character hexadecimal Account ID, not a Zone ID.');
  }
  return { apiKey, accountId };
}
