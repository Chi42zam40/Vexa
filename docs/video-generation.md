# Video generation

**Generating may cost money.** The form shows a selected-provider cost warning and official key/pricing links before Generate. Users pay the provider directly; Vexa has no credits, payments, or subscriptions. Consult [current provider pricing links](provider-connections.md#official-key-and-pricing-links), not a hardcoded app quote. Stopping/pausing/timeouts do not guarantee provider cancellation or no charge. See [deployment](deployment.md) and [security review](security-review.md) before using real credentials.

Official API references reviewed **2026-12-23**. Video is live for **fal.ai and Replicate**. The current Cloudflare Workers AI catalog has no video-generation model, so Cloudflare is not offered in this tab. Its image connection remains available and is never deleted when entering Video. Automated verification uses fake credentials and mocked provider responses, not live or paid inference.

## One video catalog

`shared/video-models.ts` is the only runtime video allowlist. It defines provider support, paired text/image endpoints, field names, defaults, supported UI durations, aspect ratios, and official schema links. The UI provider list is derived from this catalog; the server uses the same entries. The previous illustrative Kling/Wan arrays have been removed.

| Provider | Configured model | UI durations | Optional starting image |
| --- | --- | --- | --- |
| fal.ai | `fal-ai/kling-video/v2.5-turbo/pro` | 5, 10 seconds | Switches between configured `/text-to-video` and `/image-to-video`; `image_url` |
| fal.ai | `fal-ai/kling-video/v3/standard` | 3, 5, 10, 15 seconds | Switches between configured endpoints; `start_image_url` |
| Replicate | `kwaivgi/kling-v2.5-turbo-pro` | 5, 10 seconds | Same official model; `start_image` |
| Replicate | `kwaivgi/kling-v3-video` | 3, 5, 10, 15 seconds | Same official model; `start_image` |

The UI is deliberately a small supported subset, not every possible provider input. All clips are **silent**: Kling 3 has `generate_audio: false`; Replicate Kling 3 explicitly uses `mode: standard` (720p). Kling 2.5 Turbo Pro has no functional audio-generation control. Unsupported quality/seed/negative-prompt controls are not shown or sent. Provider safety checking remains enabled/default; the app offers no bypass.

Without an image, framing is 16:9, 9:16, or 1:1. With a starting image, the clip follows the source framing and **no aspect_ratio override** is sent. Durations and numeric/string parameter types are model/provider-specific: fal uses strings, Replicate uses integers. The selected duration is a request, not fabricated playback metadata; the player can show actual rendered dimensions and duration.

Kling 2.1 Master was reviewed but excluded because its current fal endpoints are marked deprecated/no longer supported. The catalog is not a promise of account entitlement, sufficient balance, provider uptime, or future model availability. For a scoped fal key, permit the actual paired endpoint IDs in the config, not just the UI grouping ID.

## Starting images stay local until Generate

The file picker accepts **PNG and JPEG**, up to **1 MiB**, each edge **300–4,096 pixels**, width/height ratio **0.4–2.5**. These conservative app limits fit inline provider requests and the selected models' minimum dimensions/shape. Larger files must be resized/compressed by the user; there is no hidden image transformation or image-generation charge.

Selection checks the signature, raster metadata, and browser decoding before enabling Generate. The server independently checks the signature, metadata, size, geometry, MIME, and base64 shape. Invalid selections do not silently turn into text-only generations; the user must choose another file or explicitly continue without an image.

Selection, preview, removal, reset, model/provider changes, and saving keys **do not upload the image**. Only Generate sends its data URI with the prompt. No caller-provided image URL, disk upload, server file cache, separate storage account, or third-party browser upload is used. The provider receives the image and any embedded metadata; its retention/content policies apply. Changing video providers clears the local frame selection and resets provider-specific controls while preserving the prompt.

## Stateless asynchronous API

All endpoints are same-origin JSON **POST** requests, with `credentials: omit` and `cache: no-store`. They reject query strings, unknown providers/models, extra JSON fields, caller URLs/webhooks, and malformed credentials. Caller-supplied upstream headers are not accepted as input or forwarded. Every call must supply the current saved key anew; there is no backend key or job store.

### 1. Submit once

`POST /api/generate/video`

```json
{
  "provider": "fal",
  "model": "fal-ai/kling-video/v2.5-turbo/pro",
  "prompt": "The camera glides slowly through a sunlit greenhouse.",
  "duration": 5,
  "aspectRatio": "16:9",
  "credentials": { "apiKey": "user-entered-key" }
}
```

With an optional `startingImage: "data:image/png;base64,…"`, `aspectRatio` must instead be `"source"`. Arbitrary remote image URLs are not supported. Prompts must contain 1–2,000 characters. Only this route accepts an enlarged JSON body, **1,450 KiB**. Every other API route keeps its existing **16 KiB** input bound.

The response is `202 Accepted`, containing only a safe job ID, normalized status, and optional numeric queue-position estimate:

```json
{ "job": { "id": "provider-job-id", "status": "queued", "queuePosition": 2 } }
```

Exactly **one** upstream create request is sent for each explicit accepted Generate action. A synchronous ref lock also prevents rapid double clicks. There is no automatic retry, fallback, batch job, second model call, or inference on key testing.

### 2. Check the existing job

`POST /api/generate/video/status`

```json
{
  "provider": "fal",
  "model": "fal-ai/kling-video/v2.5-turbo/pro",
  "jobId": "provider-job-id",
  "credentials": { "apiKey": "user-entered-key" }
}
```

Returns `{ "job": { "id": "…", "status": "queued|processing|succeeded|failed|canceled" } }`. Queue position is included only when available; it is an estimate, not a promised wait time. Raw provider logs, prompts, starting images, profiles, output URLs, billing data, errors, and headers are not relayed.

While a user-started/resumed job is pending, the browser decrypts that job's provider key for each short check, every **five seconds** after the preceding check completes. Checks never create another job. Provider switching and replacing/deleting the active connection (including from another tab) abort local waiting and ignore stale responses. A resume action always uses the **original job's provider**, never the currently selected other provider's key; errors and Settings/dashboard actions identify the original provider too.

The status UI shows queued → rendering → retrieving, elapsed wall-clock time, and a slower-job explanation after a minute. There is **no invented percentage, fake progress, or timer that marks a job successful**. Only the provider's terminal status allows output retrieval.

### 3. Retrieve the existing output

`POST /api/generate/video/output` takes the same job reference and fresh credentials as status. It verifies the job is complete, obtains its configured provider output, fetches it server-side, and returns **binary `video/mp4`** with a safe attachment filename and `no-store` headers. There is no caller-controlled URL download endpoint and no new inference.

The result becomes a local blob URL for inline playback, expanded playback, and **Download video**, and its complete MP4 is automatically saved to [Device Gallery](device-gallery.md). The studio reports local-save success or failure separately from generation. The download uses the same returned bytes, not a cross-origin URL or a repeated generation. The filename is created locally, not taken from an untrusted upstream header. The previous video stays downloadable if a follow-up request fails; stale success toasts are cleared when a new operation starts.

If retrieval fails, the UI retains the completed job and offers **Retrieve this video**. This repeats only read-only retrieval. For a missing, expired, or oversized result, check any output still available in provider history rather than paying to regenerate just to download. Expired or unretained media may be unrecoverable. Browser codec support varies: if a validated MP4 cannot play in that browser, the UI explains this while keeping its file download available.

## Provider modules

The adapters are separate: `server/video/providers/fal.ts` and `server/video/providers/replicate.ts`. Existing read-only connection and image adapters remain separate and unchanged in behavior.

### fal.ai

- Create: `POST https://queue.fal.run/{configured_text_or_image_endpoint}`.
- Authentication: `Authorization: Key …`.
- Queue headers: `X-Fal-No-Retry: 1`, `X-Fal-Store-IO: 0`, and a 600-second request-start timeout.
- Status/result: fixed `GET https://queue.fal.run/fal-ai/kling-video/requests/{validated_id}/status` and the same path without `/status`.
- Queue URLs use **owner/app only**, not the model/version/text-or-image suffix. Returned status/result/cancel URLs and log arrays are never followed or relayed.
- `IN_QUEUE`, `IN_PROGRESS`, and `COMPLETED` map to safe states. A `COMPLETED` response containing `error`/`error_type` is **not** a success.
- Result shape: `video.url`; the proxy retrieves the file without forwarding credentials to its CDN.
- Disabling IO-history storage means fal dashboard input/output JSON may not be recoverable later; download while the page still has the job. It is not a universal guarantee of upstream log/media deletion or privacy. The provider still needs job/input/output data to process the request, under its own policies.

### Replicate

- One asynchronous official-model `POST https://api.replicate.com/v1/models/{configured_owner}/{configured_model}/predictions`.
- Authentication: Bearer token. No `Prefer: wait`; no webhook.
- `Cancel-After: 1800s` places a **provider-side 30-minute deadline** on the prediction; resuming checks does not extend it.
- Fixed status/result `GET https://api.replicate.com/v1/predictions/{validated_id}`. The adapter checks returned IDs/model IDs when provided and rejects unknown status or removed output.
- `starting`/`processing`/`succeeded`/`failed`/`canceled` (and provider-aborted) states are handled. Only a successful URI output is retrieved.
- Inline data URI input avoids separate file-storage operations. The app's 1 MiB frame limit is intentionally conservative relative to the provider's data-URI guidance.
- API output files expire under provider policy (typically one hour). Download promptly.

## Pause, errors, and billing

**Pause status checks** stops local polling; it does **not cancel** provider work, waive charges, or delete a provider job. Resume checks the same ID. Pending/paused jobs block a new Generate until resumed or explicitly removed with confirmation. Removing the local reference is not provider cancellation.

A local ceiling of **30 minutes of checks per start/resume** pauses waiting without resubmitting or pretending the provider stopped. A submission timeout or stopping before the provider returns an ID is ambiguous: it may already have been accepted and charged. The app shows that warning; use provider history before submitting again. No automatic retry is safe for an uncertain billable submission.

Network/auth/rate/status/output failures pause the existing job for deliberate recovery. Terminal failed/canceled states are clearly labeled. Static errors in `shared/video-errors.ts` distinguish invalid keys, permissions, balance/payment problems, rate limits, rejected input, safety refusals, failures, cancellation, timeouts, incomplete output, invalid MP4, and output size limits. Arbitrary upstream message/title/URL/stack fields are never shown. A safe bounded Retry-After can be displayed.

fal's legacy exhausted-balance 403 detail is classified only by a bounded known-pattern check, not echoed. Generic 403 stays an access error. Replicate's low-credit rate limit stays a **429 rate limit**, not a guessed zero-balance error. Unknown formats fall back to a static failure.

Job references and selected frames remain **page-memory only**. Refreshing or leaving Video drops the pending in-app job reference, without canceling provider work. Check provider history for status or any retained output; recovery of an unfinished/unretrieved job after leaving is not guaranteed. Once a completed MP4 is retrieved and its local save succeeds, its original bytes and prompt metadata persist in [Device Gallery](device-gallery.md), independently of provider links/keys. A failed local save retains a temporary in-app download/retry copy until refresh. There is no background provider sync, server job queue, app account, billing integration, or automatic key transmission to recover jobs on reload.

## Bounds and deployment

- Short submission/status whole-request deadline: **20 seconds**; output retrieval: **90 seconds**, including stalled response bodies/media.
- Browser deadlines: 25 seconds for short calls, 100 seconds for retrieval. Vite retains a 135-second API proxy timeout for the existing image workflow.
- Limits per server process: **10 submissions, 240 checks, 20 output requests per minute**, and **four concurrent requests** across these video actions. Only counters are retained; no per-key/IP/job registry. Disconnects abort request-local upstream transport and release the slot.
- Upstream JSON: at most 2 MiB (providers may echo input); error bodies: 32 KiB; output: **64 MiB**. Streams are bounded even without Content-Length.
- Output must be MP4 with an expected ISO container brand, complete bounded top-level boxes, a video track marker, and media data. This is conservative container validation, not a codec decoder.
- Media retrieval accepts HTTPS only on `fal.media`/subdomains, `replicate.delivery`/subdomains, plus fal's specifically documented `storage.googleapis.com/falserverless/` bucket path. No URL credentials, nonstandard port, fragment, redirect, API auth, incoming headers, cookie, or referrer is forwarded.
- Production CSP explicitly permits **local blob media**, without allowing direct browser-to-provider connections or third-party scripts.

Allow outbound HTTPS to `queue.fal.run`, `api.replicate.com`, and the permitted provider media hosts; allow `storage.googleapis.com` only for the documented fal bucket if restricting by path. Existing image/connection hosts are still required for those features. Restricted sandbox egress is not a claim of an invalid key; live interoperability still needs an authorized test from the deployment.

Credentials are decrypted on the device only for the user's operation, used transiently in each proxy request, and never saved/logged on the backend. Input references are cleared and request-local key references released; JavaScript cannot promise physical memory erasure. No upstream response/error or request object is logged. Use HTTPS and disable/redact infrastructure body/header/APM/session-replay capture on **all three** video routes, not just submit. Provider retention/billing policies and hosting logs are outside the app's control. See [device-vault security](provider-connections.md).

## Verification and official references

Mocked API/client/browser tests exercise every configured model/duration/input mapping; fixed polling URLs; status transitions; slow jobs; pause/resume/30-minute ceiling; stale and cross-tab changes; original-provider credential isolation; image validation; safe billing/key/rate errors; same-job output retries; binary bounds; disconnect/concurrency behavior; real MP4 playback/download; and Image/Settings regressions. Fixtures are intentionally tiny synthetic media, not user data. No real key, provider job, inference charge, or environment-loaded credential is used.

- [fal Kling 2.5 text schema](https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/pro/text-to-video/api) and [image schema](https://fal.ai/models/fal-ai/kling-video/v2.5-turbo/pro/image-to-video/api)
- [fal Kling 3 Standard text schema](https://fal.ai/models/fal-ai/kling-video/v3/standard/text-to-video/api) and [image schema](https://fal.ai/models/fal-ai/kling-video/v3/standard/image-to-video/api)
- [fal queue lifecycle and owner/app paths](https://fal.ai/docs/documentation/model-apis/inference/queue), [file inputs/data URIs](https://fal.ai/docs/documentation/model-apis/fal-cdn), [request headers](https://fal.ai/docs/documentation/model-apis/common-parameters)
- [Replicate Kling 2.5 schema](https://replicate.com/kwaivgi/kling-v2.5-turbo-pro/api/schema), [Kling 3 schema](https://replicate.com/kwaivgi/kling-v3-video/api/schema)
- [Replicate async predictions](https://replicate.com/docs/topics/predictions/create-a-prediction), [HTTP/deadline reference](https://replicate.com/docs/reference/http), [input files](https://replicate.com/docs/topics/predictions/input-files), [output files](https://replicate.com/docs/topics/predictions/output-files)
- [Cloudflare Workers AI model catalog](https://developers.cloudflare.com/workers-ai/models/)
