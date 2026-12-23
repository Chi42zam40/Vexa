# Image generation

**Generating may cost money.** The form shows a selected-provider cost warning and official key/pricing links before Generate. Users pay the provider directly; Vexa has no credits, payments, or subscriptions. Consult [current provider pricing links](provider-connections.md#official-key-and-pricing-links), not a hardcoded app quote. Stopping/pausing/timeouts do not guarantee provider cancellation or no charge. See [deployment](deployment.md) and [security review](security-review.md) before using real credentials.

Official schemas reviewed **2026-12-23**. Image generation is live; [Video generation](video-generation.md) is live separately. [Gallery](device-gallery.md) saves completed original files on this device. Automated checks use fake keys and mocked responses, never paid/live inference.

## One model config

`shared/image-models.ts` is the **only runtime image catalog**. The browser picker, supported aspect-ratio controls, server allowlist, and adapter defaults read it. Models are curated, not account-specific discovery: availability, permissions, terms, and sufficient provider balance still apply. Never add an unreviewed model just because it has a similar name.

| Provider | Model ID | Supported UI ratios | Documented request mapping |
| --- | --- | --- | --- |
| fal.ai | `fal-ai/flux/schnell` | 1:1, 4:5, 16:9 | `image_size: {width,height}`, 4 steps |
| fal.ai | `fal-ai/flux/dev` | 1:1, 4:5, 16:9 | `image_size: {width,height}`, 28 steps |
| Replicate | `black-forest-labs/flux-schnell` | 1:1, 4:5, 16:9 | `aspect_ratio`, 4 steps |
| Replicate | `black-forest-labs/flux-dev` | 1:1, 4:5, 16:9 | `aspect_ratio`, 28 steps |
| Cloudflare | `@cf/black-forest-labs/flux-1-schnell` | 1:1 only | `prompt` and `steps: 4` only; no sizing/seed fields |
| Cloudflare | `@cf/leonardo/lucid-origin` | 1:1, 4:5, 16:9 | `width`, `height`, `num_steps: 20` |

For models accepting dimensions, presets are 1024×1024, 768×960, and 1024×576. Replicate chooses its output dimensions from `aspect_ratio`; Vexa shows the **actual decoded dimensions** rather than claiming a fixed resolution. Cloudflare FLUX Schnell's closed schema has **no width, height, aspect_ratio, or seed**, so only square is offered. Lucid Origin provides the variable-aspect alternative. No unsupported parameter is silently sent or ignored.

Each click requests **one image**. There is no batch count, fake quality control, unsupported negative prompt, automatic fallback, automatic test, or hidden generation. Provider safety checkers remain enabled/default; Vexa does not expose a bypass.

## Explicit credential boundary

The Image page decrypts the selected provider's saved connection **only after Generate**. It sends:

```http
POST /api/generate/image
Content-Type: application/json
```

```json
{
  "provider": "fal",
  "model": "fal-ai/flux/schnell",
  "prompt": "A sunlit greenhouse beside a still lake.",
  "aspectRatio": "16:9",
  "credentials": { "apiKey": "user-entered-key" }
}
```

Cloudflare's nested `credentials` also requires `accountId`. Other fields, query strings, unknown providers/models, cross-provider model IDs, unsupported ratios, malformed credentials, and prompts outside 1–2,000 characters are rejected before inference. Requests must be JSON, same-origin, and at most 16 KiB. The backend never retrieves a server-side key; credentials must be supplied anew every time.

Separate adapters in `server/providers/{fal,replicate,cloudflare}.ts` implement their own protocol:

- **fal.ai:** one direct `POST https://fal.run/{configured_model}` with `Authorization: Key …`. Inputs include `num_images: 1`, PNG, safety checking, and `sync_mode: true` for inline output. `X-Fal-No-Retry: 1`, `X-Fal-Store-IO: 0`, and a 60-second time-to-start limit are set. This uses direct synchronous inference, not a durable queue. Inline PNG/JPEG/WebP is handled; a documented fal CDN output can be retrieved without forwarding credentials.
- **Replicate:** one `POST https://api.replicate.com/v1/models/{configured_owner}/{configured_model}/predictions`, Bearer auth, `Prefer: wait=10`, `Cancel-After: 110s`, `num_outputs: 1`, and PNG. If starting/processing with no output, the same validated prediction ID is polled via fixed `GET /v1/predictions/{id}` URLs every 1.5 seconds. No create request is retried. The API may return complete file output while status is still processing; that documented case is supported. Failures, cancellation, removed output, unknown states, and missing/mismatched IDs cannot become successful results. Returned `urls.get`, `Location`, webhooks, and arbitrary caller URLs are never followed.
- **Cloudflare:** one Bearer-authenticated `POST https://api.cloudflare.com/client/v4/accounts/{validated_account_id}/ai/run/{configured_model}`. The adapter requires `success: true`, an empty errors array, and a base64 `result.image`. `success: false` at HTTP 200 is still an error. The fixed-size and dimensional models have separate payload mappings.

## Result and download

Success is **binary PNG/JPEG/WebP**, not an upstream JSON response, signed URL, key, Account ID, provider log, or profile. The proxy bounds response bodies (14 MiB JSON, 32 KiB error data, 10 MiB raster image), checks raster signatures and metadata (at most 8,192 pixels per edge), and returns `Content-Type`, a safe attachment filename, and `Cache-Control: no-store`. SVG/HTML and unexpected output types are rejected.

Only HTTPS on `fal.media`/its subdomains or `replicate.delivery`/its subdomains can be used for provider media retrieval. No URL credentials, nonstandard port, fragment, or redirect is accepted. Media requests receive **no Authorization, cookies, incoming headers, or referrer**. Cloudflare output is inline. There is no public download-proxy endpoint taking a URL.

The browser decodes the returned blob before displaying success, creates a temporary local blob URL, and uses that same blob for **Download image**. No cross-origin `download` workaround, provider authentication on a CDN request, or second generation is needed. The downloaded extension matches the actual raster type.

The last successful image remains downloadable when a later request fails. The validated original and whitelisted prompt/model metadata save automatically to [Device Gallery](device-gallery.md), separately from generation status. Only a committed local save is reported as saved; quota/blocked-storage failures leave a temporary downloadable file with a local retry, never a second inference. Replaced/cleared studio images and leaving the Image page revoke studio blob URLs, not saved Gallery files. Download important originals as backups against browser storage eviction/clearing. Nothing is uploaded to a backend media store, localStorage, or service-worker cache.

## Errors and billing safety

`shared/image-errors.ts` contains the only user-facing generation error messages. The browser ignores arbitrary provider/proxy message, title, URL, stack, input, and profile fields—even for known codes.

| Signal | Application error | User action |
| --- | --- | --- |
| HTTP 401 / invalid-token signal | `INVALID_KEY` | Replace/check the saved key |
| HTTP 402 | `INSUFFICIENT_BALANCE` | Check provider balance and billing |
| fal 403 with legacy exhausted-balance/insufficient-funds/TOP_UP detail | `INSUFFICIENT_BALANCE` | Check fal billing; not an invalid-key or rate-limit claim |
| Generic HTTP 403 / Cloudflare authentication-scope error | `PROVIDER_FORBIDDEN` | Check permissions, account scope, account status, and model access |
| HTTP 429 / capacity | `PROVIDER_RATE_LIMITED` | Wait; a safe numeric Retry-After is shown when supplied |
| Cloudflare 3036, or legacy quota response 4006 | `QUOTA_EXCEEDED` | Review provider allowance/plan; no fixed reset time is promised |
| Cloudflare 5035 | `PAID_PLAN_REQUIRED` | Review the provider plan or use another model |
| fal typed content-policy refusal / flagged output | `CONTENT_BLOCKED` | Revise the prompt |
| Timeout, canceled prediction, network loss, bad media, upstream failure | Distinct static error | Check provider dashboard before submitting again |

Replicate rate limits can become stricter at **low** balance; a 429 mentioning low credit is still a rate limit, **not a claim of zero balance**. fal admin locks are access errors, not guessed billing locks. Cloudflare's generic authentication error can indicate missing scope, so it is not automatically labeled an invalid token.

There are **no automatic generation retries or cross-provider fallbacks**. A synchronous ref lock prevents double clicks; inputs are locked while generating. Provider switching, connection replacement/deletion (including another tab), leaving the page, and Stop waiting abort local waiting and ignore stale replies. A previous image is always labeled with its original provider/model.

The server has a **120-second whole-operation deadline**, including stalled bodies/media/polling. The browser waits at most 130 seconds; Vite's proxy is configured for 135 seconds. Limits are four concurrent image operations and 20 validated requests/minute per server process; only counters are retained, not keys or IP addresses. Production ingress must allow a response long enough for this blocking workflow. This is a small Express app, **not a serverless long-job service**.

**Stopping, network loss, or timing out does not guarantee provider cancellation or that nothing was charged.** Replicate has its provider-side 110-second deadline; fal direct inference and Cloudflare do not expose a job handle here. Vexa aborts transport but cannot promise the provider stops computing. Always check provider history/billing before resubmitting. No live-key or paid-inference verification was performed during development.

## Privacy and deployment

Credentials, prompts, and images are used only in request-scoped memory by the backend: no filesystem writes, database, cache, session, queue, job registry, analytics, raw upstream logging, or account sync. Parsed input references are cleared and credential references released; JavaScript cannot guarantee physical memory erasure. The device vault's XSS/extension/unlocked-device limitations still apply; see [connection security](provider-connections.md).

Use HTTPS for real credentials and disable/redact request-body/header capture, APM payload capture, reverse-proxy debugging, and session replay. The application cannot control independent hosting logs or provider retention/billing policies. Do not put keys in environment files, URLs, tests, screenshots, terminal commands, or issue reports. Production CSP permits local blob image previews/downloads without third-party scripts or direct browser-to-provider connections.

Allow outbound HTTPS to `fal.run`, `api.replicate.com`, `api.cloudflare.com`, and permitted provider CDN subdomains. Connection tests additionally use `api.fal.ai`. This sandbox restricts provider egress; a deployable adapter is not a claim that live provider calls can run from the sandbox. All automated provider tests inject mocks and intentionally fake credentials.

## Official sources

- [fal Schnell schema](https://fal.ai/models/fal-ai/flux/schnell/api), [fal Dev schema](https://fal.ai/models/fal-ai/flux/dev/api)
- [fal synchronous inference](https://fal.ai/docs/documentation/model-apis/inference/synchronous), [platform headers](https://fal.ai/docs/documentation/model-apis/common-parameters)
- [fal model errors](https://fal.ai/docs/documentation/model-apis/errors), [request errors](https://fal.ai/docs/documentation/model-apis/request-errors), [billing-lock FAQ](https://fal.ai/docs/documentation/model-apis/faq)
- [Replicate Schnell schema](https://replicate.com/black-forest-labs/flux-schnell/api/schema), [Dev schema](https://replicate.com/black-forest-labs/flux-dev/api/schema)
- [Replicate HTTP API](https://replicate.com/docs/reference/http), [sync/async predictions](https://replicate.com/docs/topics/predictions/create-a-prediction), [output files and CDN domains](https://replicate.com/docs/topics/predictions/output-files), [rate limits](https://replicate.com/docs/topics/predictions/rate-limits)
- [Cloudflare FLUX Schnell](https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/), [closed input schema](https://developers.cloudflare.com/workers-ai/models/flux-1-schnell/schema-input.json)
- [Cloudflare Lucid Origin](https://developers.cloudflare.com/workers-ai/models/lucid-origin/), [dimensional input schema](https://developers.cloudflare.com/workers-ai/models/lucid-origin/schema-input.json), [official model metadata confirming the full ID](https://github.com/cloudflare/cloudflare-docs/blob/production/src/content/workers-ai-models/lucid-origin.json), [Workers AI errors](https://developers.cloudflare.com/workers-ai/platform/errors/)

The published Cloudflare error table documents **3036**; 4006 is treated conservatively as a legacy quota variant, not a separately guaranteed documented contract or reset time. Static generic errors remain the fallback for unknown formats/codes.
