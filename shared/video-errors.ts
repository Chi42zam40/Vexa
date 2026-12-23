/** Static messages only. Never render arbitrary provider messages, logs, URLs, or exceptions. */
export const videoErrors = {
  INVALID_PROVIDER: { status: 400, title: 'Choose a video provider', message: 'Video generation is available here with fal.ai and Replicate. Cloudflare remains available for images.', action: 'none' },
  INVALID_MODEL: { status: 400, title: 'Choose a supported video model', message: 'Select a video model offered by the chosen provider.', action: 'none' },
  INVALID_PROMPT: { status: 400, title: 'Set the scene', message: 'Enter a prompt between 1 and 2,000 characters.', action: 'none' },
  INVALID_DURATION: { status: 400, title: 'Choose a supported duration', message: 'Choose a duration listed for this model. Longer videos may cost more.', action: 'none' },
  INVALID_ASPECT_RATIO: { status: 400, title: 'Check the video framing', message: 'Choose a supported aspect ratio, or use the starting image’s framing.', action: 'none' },
  INVALID_START_IMAGE: { status: 400, title: 'Check your starting image', message: 'Use a valid PNG or JPEG up to 1 MiB, 300–4,096 pixels on each side, with a width-to-height ratio between 0.4 and 2.5. No image URL is needed.', action: 'none' },
  INVALID_REQUEST: { status: 400, title: 'Check the video request', message: 'The video request is invalid. Reload the page and check the selected options.', action: 'none' },
  INVALID_JOB: { status: 400, title: 'Invalid video job', message: 'This video job cannot be checked. Use the provider dashboard to find the original request rather than generating again.', action: 'dashboard' },
  MISSING_KEY: { status: 400, title: 'Add your video connection', message: 'Save a key for this video provider in Settings before generating.', action: 'settings' },
  INVALID_CREDENTIALS: { status: 400, title: 'Check your connection', message: 'The key or token is missing or malformed. Review it in Settings.', action: 'settings' },
  VAULT_UNAVAILABLE: { status: 400, title: 'Device storage is unavailable', message: 'Use HTTPS or localhost and allow browser storage. Your saved video key could not be read.', action: 'settings' },
  INVALID_KEY: { status: 401, title: 'Invalid API key or token', message: 'The provider rejected the key or token. Check it in Settings and replace it if expired or revoked.', action: 'settings' },
  INSUFFICIENT_BALANCE: { status: 402, title: 'Insufficient provider balance', message: 'The provider reported a balance or payment problem. Check provider billing before submitting again.', action: 'dashboard' },
  PROVIDER_FORBIDDEN: { status: 403, title: 'Video access denied', message: 'Check the token’s permissions, account status, and access to this video model.', action: 'settings' },
  PROVIDER_RATE_LIMITED: { status: 429, title: 'Rate limit reached', message: 'The provider is limiting requests. Wait before resuming checks. No new generation was automatically submitted.', action: 'none' },
  STUDIO_BUSY: { status: 429, title: 'The video studio is busy', message: 'Too many requests are using this server. Wait a minute. Existing provider jobs are not resubmitted.', action: 'none' },
  PROVIDER_UNAVAILABLE: { status: 502, title: 'Video provider unavailable', message: 'The provider could not complete this request. Check its dashboard before submitting again; an accepted job may still run and be charged.', action: 'dashboard' },
  PROVIDER_UNREACHABLE: { status: 502, title: 'Could not reach the video provider', message: 'Check the server’s network access and provider status. An accepted job may still run and be charged. Do not submit again without checking its dashboard.', action: 'dashboard' },
  PROXY_UNAVAILABLE: { status: 502, title: 'Connection to the studio was lost', message: 'An accepted video job may still be running. Resume checks for the same job if available, or check the provider dashboard before submitting again.', action: 'dashboard' },
  REQUEST_TIMEOUT: { status: 504, title: 'The video request took too long', message: 'This network request timed out, not necessarily the video job. Resume checks for the same job or check the provider dashboard before submitting again.', action: 'dashboard' },
  MODEL_UNAVAILABLE: { status: 502, title: 'Video model unavailable', message: 'The provider could not find this model or job. Check its dashboard; do not pay for a new generation just to retrieve an existing one.', action: 'dashboard' },
  INPUT_REJECTED: { status: 422, title: 'The provider rejected this input', message: 'Check the prompt and starting image against the model’s requirements. No automatic retry was made.', action: 'none' },
  CONTENT_BLOCKED: { status: 422, title: 'The provider declined this video', message: 'The provider’s safety checks blocked the request. Revise the prompt or starting image before submitting again.', action: 'none' },
  JOB_FAILED: { status: 422, title: 'Video generation failed', message: 'The provider reported that this job failed. Check its history and billing before starting another video.', action: 'dashboard' },
  JOB_CANCELED: { status: 422, title: 'The provider stopped this video', message: 'The job was canceled or reached its provider deadline. Work already done may be charged; check the provider dashboard.', action: 'dashboard' },
  JOB_NOT_READY: { status: 409, title: 'The video is still rendering', message: 'The original job is not ready for download. Resume status checks; a new generation is not needed.', action: 'none' },
  INVALID_PROVIDER_RESPONSE: { status: 502, title: 'Unexpected video response', message: 'The provider did not return a recognizable video-job response. Check the original request in its dashboard before submitting again.', action: 'dashboard' },
  OUTPUT_UNAVAILABLE: { status: 502, title: 'Could not retrieve the video', message: 'Try retrieving this same job again or download from the provider dashboard. Do not pay for another generation just to download it.', action: 'dashboard' },
  INVALID_VIDEO: { status: 502, title: 'No usable MP4 was returned', message: 'The video output could not be read as an MP4. Retrieve the same job again or check its output in the provider dashboard.', action: 'dashboard' },
  VIDEO_TOO_LARGE: { status: 502, title: 'The video is too large for this studio', message: 'The output exceeds the studio’s 64 MiB download limit. Download it from the provider dashboard rather than generating again.', action: 'dashboard' },
} as const;
export type VideoErrorCode = keyof typeof videoErrors;
export function isVideoErrorCode(value: unknown): value is VideoErrorCode { return typeof value === 'string' && Object.hasOwn(videoErrors, value); }
export class VideoGenerationError extends Error {
  constructor(public readonly code: VideoErrorCode, public readonly retryAfter?: number) { super(videoErrors[code].message); this.name = 'VideoGenerationError'; }
}
