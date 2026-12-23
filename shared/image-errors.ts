/** Static messages only. Never display or log provider error strings, which may echo secrets. */
export const imageErrors = {
  MISSING_KEY: { status: 400, title: 'Add your provider connection', message: 'Save a key for this provider in Settings before generating an image.', action: 'settings' },
  VAULT_UNAVAILABLE: { status: 400, title: 'Device storage is unavailable', message: 'Use HTTPS or localhost, allow browser storage, then reload. Your saved key could not be read.', action: 'settings' },
  INVALID_KEY: { status: 401, title: 'Invalid API key or token', message: 'The provider rejected your key or token. Check it in Settings and replace it if expired or revoked.', action: 'settings' },
  INVALID_CREDENTIALS: { status: 400, title: 'Check your connection', message: 'The key or account details are missing or invalid. Review this provider in Settings.', action: 'settings' },
  INVALID_ACCOUNT_ID: { status: 400, title: 'Check your Cloudflare Account ID', message: 'Cloudflare needs the 32-character Account ID for the token’s account, not a Zone ID.', action: 'settings' },
  INSUFFICIENT_BALANCE: { status: 402, title: 'Insufficient provider balance', message: 'The provider reported a balance or payment problem. Check your balance and billing in the provider dashboard before trying again.', action: 'billing' },
  QUOTA_EXCEEDED: { status: 429, title: 'Provider allowance used up', message: 'Your provider’s usage allowance is exhausted. Check its usage dashboard and plan, or wait for the allowance to become available.', action: 'billing' },
  PAID_PLAN_REQUIRED: { status: 403, title: 'Provider plan required', message: 'This model requires a paid provider plan. Review the plan in your provider dashboard or choose another model.', action: 'billing' },
  PROVIDER_RATE_LIMITED: { status: 429, title: 'Rate limit reached', message: 'The provider is rate-limiting requests or is at capacity. Wait before generating again. No automatic retry was made.', action: 'none' },
  GENERATION_RATE_LIMITED: { status: 429, title: 'The studio is busy', message: 'Too many image requests are running through this server. Wait a minute and try again.', action: 'none' },
  PROVIDER_FORBIDDEN: { status: 403, title: 'Provider access denied', message: 'Check the token’s permissions, Account ID, account status, and access to this model. A denied request does not always mean the key is invalid.', action: 'settings' },
  INVALID_PROVIDER: { status: 400, title: 'Choose a provider', message: 'Choose fal.ai, Replicate, or Cloudflare Workers AI.', action: 'none' },
  INVALID_MODEL: { status: 400, title: 'Choose a supported model', message: 'This model is not enabled for the chosen provider. Select one from the model picker.', action: 'none' },
  INVALID_PROMPT: { status: 400, title: 'Describe your image', message: 'Enter a prompt between 1 and 2,000 characters.', action: 'none' },
  INVALID_ASPECT_RATIO: { status: 400, title: 'Choose a supported aspect ratio', message: 'This aspect ratio is not supported by the selected model.', action: 'none' },
  INVALID_REQUEST: { status: 400, title: 'Check the image request', message: 'The image request is invalid. Reload the page and try again.', action: 'none' },
  INPUT_REJECTED: { status: 422, title: 'The provider rejected this input', message: 'Try a different prompt or model. No automatic retry was made.', action: 'none' },
  CONTENT_BLOCKED: { status: 422, title: 'The provider declined this prompt', message: 'The provider’s safety checks blocked this generation. Revise the prompt before trying again.', action: 'none' },
  MODEL_UNAVAILABLE: { status: 502, title: 'Model unavailable', message: 'The provider could not find or run this model. Choose another supported model or check its status.', action: 'none' },
  GENERATION_TIMEOUT: { status: 504, title: 'The image took too long', message: 'The studio stopped waiting. The provider may still finish and charge for this request. Check your provider dashboard before submitting again.', action: 'none' },
  GENERATION_CANCELED: { status: 422, title: 'The provider stopped the request', message: 'The prediction was canceled or reached its provider deadline. Check the provider dashboard before submitting again; work already done may be charged.', action: 'none' },
  PROVIDER_UNREACHABLE: { status: 502, title: 'Could not reach the provider', message: 'Check the server’s outbound network access and the provider’s status. If the request was accepted, it may still finish and be charged. Check your dashboard before retrying.', action: 'none' },
  PROVIDER_UNAVAILABLE: { status: 502, title: 'Provider temporarily unavailable', message: 'The provider could not complete the request. No automatic retry was made. Check its dashboard before submitting again.', action: 'none' },
  GENERATION_FAILED: { status: 502, title: 'Image generation failed', message: 'The provider did not return a completed image. Check the provider dashboard for this request before generating again.', action: 'none' },
  INVALID_IMAGE: { status: 502, title: 'No usable image was returned', message: 'The provider’s image could not be read. Check the provider dashboard before trying again; a generation may already have been charged.', action: 'none' },
  IMAGE_TOO_LARGE: { status: 502, title: 'The image is too large', message: 'The returned image exceeds this studio’s 10 MB limit. Check the provider dashboard to retrieve it. Do not regenerate just to download it.', action: 'none' },
  OUTPUT_UNAVAILABLE: { status: 502, title: 'Could not retrieve the image', message: 'The image was generated but its output could not be downloaded. Check the provider dashboard to retrieve it rather than paying for a new generation.', action: 'none' },
  PROXY_UNAVAILABLE: { status: 502, title: 'Connection to the studio was lost', message: 'Check that the backend is running. A submitted request may still finish and be charged; check the provider dashboard before retrying.', action: 'none' },
} as const;
export type ImageErrorCode = keyof typeof imageErrors;
export function isImageErrorCode(code: unknown): code is ImageErrorCode {
  return typeof code === 'string' && Object.hasOwn(imageErrors, code);
}
export class ImageGenerationError extends Error {
  constructor(public readonly code: ImageErrorCode, public readonly retryAfter?: number) {
    super(imageErrors[code].message);
    this.name = 'ImageGenerationError';
  }
}
