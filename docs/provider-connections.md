# Provider connection implementation notes

Official API references reviewed **2026-12-23**. This document covers the read-only **Test connection** action, not generation. No inference endpoint is called by a connection test, no app credits/subscriptions are sold, and Vexa does not charge for a test. The separate live workflows are documented in [Image generation](image-generation.md) and [Video generation](video-generation.md). A successful read-only check does not prove a provider balance, model entitlement, inference permission, or future availability.

## Official key and pricing links

**Generation may cost money.** Users pay their provider directly. Vexa has no app credits, payments, subscriptions, or accounts. The live Image/Video forms show the selected provider's cost warning, key and pricing links before Generate; this read-only connection check does not run inference.

| Provider | Key/token management | Pricing |
| --- | --- | --- |
| fal.ai | https://fal.ai/dashboard/keys | https://fal.ai/pricing |
| Replicate | https://replicate.com/account/api-tokens | https://replicate.com/pricing |
| Cloudflare Workers AI | https://dash.cloudflare.com/profile/api-tokens | https://developers.cloudflare.com/workers-ai/platform/pricing/ |

Key pages require login. Pricing is model/option/plan-dependent and can change; no fixed prices or blanket free-generation promise is made. Cloudflare token/Account ID setup is in its REST guide below.

## fal.ai

- UI module: `client/src/providers/fal.ts`
- Backend module: `server/providers/fal.ts`
- Required input: the complete API key. No separate user, team, or account ID.
- Request: `GET https://api.fal.ai/v1/models/pricing?endpoint_id=fal-ai%2Fflux%2Fdev`
- Authentication: `Authorization: Key <key>`
- Success: HTTP 2xx with the documented `prices` array and no `error` envelope. Pricing data is immediately discarded; it is neither returned to the browser nor persisted.
- The pricing reference explicitly requires authentication with **no additional permission**. The API preset is appropriate; do not request a FULL key for this check.
- **Do not use `/v1/models` to verify a key.** The current model-search reference says authentication is optional. A public catalog response is not proof of a valid key.
- No generation call, usage query, billing mutation, key-management call, or administrative permission is used by this test.

Official sources:

- https://fal.ai/docs/platform-apis/v1/models/pricing
- https://fal.ai/docs/platform-apis/v1/models
- https://fal.ai/docs/api-reference/platform-apis/authentication
- https://fal.ai/docs/documentation/model-apis/authentication/key-based

## Replicate

- UI module: `client/src/providers/replicate.ts`
- Backend module: `server/providers/replicate.ts`
- Required input: an API token. No separate username or organization ID.
- Request: `GET https://api.replicate.com/v1/account`
- Authentication: `Authorization: Bearer <token>`
- Success: HTTP 2xx with an account `type` (`user` or `organization`) and nonempty `username`.
- The token determines the account. Account name, username, and profile URLs are discarded, not relayed or stored.
- No prediction, deployment, training, billing, or webhook-secret endpoint is used by this test.

Official source:

- https://replicate.com/docs/reference/http#authentication
- https://replicate.com/docs/reference/http#account.get

## Cloudflare Workers AI

- UI module: `client/src/providers/cloudflare.ts`
- Backend module: `server/providers/cloudflare.ts`
- Required input: a scoped API token and the **Account ID** (32 hexadecimal characters), not a Zone ID.
- Request: `GET https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/models/search?per_page=1`
- Authentication: `Authorization: Bearer <token>`
- Success: HTTP 2xx, `success: true`, an empty `errors` array, and a `result` array.
- User API tokens and account-owned API tokens use the same account-scoped endpoint. This avoids the incorrect assumption that every token can be verified at `/user/tokens/verify`.
- Prefer a token scoped to the intended account with **Workers AI Read** (or Workers AI Write). The search endpoint also accepts other permissions listed in its official reference, including Workers AI Metadata Read; therefore passing model search alone **does not** establish inference permission.
- API tokens are preferred over Global API Keys. Vexa deliberately does not collect an account email or support Global API Key authentication.
- This test executes no AI model, configures no AI Gateway, and modifies no provider billing settings.

Official sources:

- https://developers.cloudflare.com/api/ai/models/methods/list/
- https://developers.cloudflare.com/workers-ai/get-started/rest-api/
- https://developers.cloudflare.com/fundamentals/api/get-started/account-owned-tokens/

## Proxy boundary

`POST /api/providers/{fal|replicate|cloudflare}/test` accepts only a JSON body:

```json
{ "apiKey": "the-user-supplied-key" }
```

Cloudflare additionally requires `accountId`. Other properties, query parameters, invalid provider IDs, internal whitespace/control characters in tokens, and malformed account IDs are rejected before any upstream request. Tokens are opaque: no hardcoded token prefix, UUID, or legacy key format is required.

Each module constructs a fixed HTTPS destination. Caller-supplied upstream URLs and arbitrary forwarded headers are never supported. Cloudflare's Account ID is strictly validated before entering a URL. Redirects and retries are disabled. Incoming cookies are not forwarded. Browser requests use relative same-origin `/api` URLs, JSON content type, `credentials: omit`, and `cache: no-store`, and `referrerPolicy: no-referrer`. The browser additionally bounds check responses at 16 KiB and 12 seconds, verifies the provider/check/date, allowlists error codes, and discards arbitrary upstream fields.

The proxy has an 8-second whole-check deadline, a 64 KiB upstream-body limit, a 16 KiB incoming JSON limit, a maximum of four concurrent checks, and a global cap of 30 valid checks per minute. Limit counters contain no IP addresses, keys, or account details. API responses are `no-store`; cross-site and same-site-sibling browser requests are denied without enabling CORS. Set the public `APP_ORIGIN` in production to reject present mismatched Origin headers. This is not authentication: non-browser callers can omit/spoof origin metadata and still must supply their own credentials.

Upstream response bodies, arbitrary error messages, profile data, headers, and exceptions are never logged or returned. Only a static provider-owned success description or an application-owned error code/message is returned. The browser maps codes to its own fixed messages as a second boundary. Errors distinguish rejection (401), permission denial (403), rate limit (429), timeout (504), and unreachable/unexpected upstream responses (502).

Credentials exist only in request-scoped process memory while forwarding the check. Parsed body references are cleared early and request-local credential references are released afterward. JavaScript cannot guarantee immediate physical memory erasure. No environment variables, database, filesystem, server cache, session, job queue, analytics, or logger is used to retain credentials. Keys are required anew for every check.

For deployment, use HTTPS for the public app and upstream requests, protect any TLS-edge-to-Node hop, and disable/redact **infrastructure** request-body/header capture, APM payload recording, error replay, and debugging middleware on this endpoint. Application code cannot control a hosting provider's independent logging configuration. Do not put real keys in URLs, terminal commands, issue reports, or test fixtures.

## Device vault

- IndexedDB database: `vexa-device-v1`, scoped to the browser profile and exact origin.
- Each provider's normalized key and account details are encrypted together with Web Crypto **AES-256-GCM**.
- Each write gets a fresh 12-byte random IV. Additional authenticated data binds the version and provider ID.
- The non-extractable CryptoKey is also persisted locally in IndexedDB; it is never transmitted. Concurrent tabs agree on the same stored key.
- There is no localStorage/sessionStorage copy, plaintext fallback, server synchronization, or account-based recovery. Device/browser backups are outside Vexa's control.
- HTTPS (or localhost), Web Crypto, and writable IndexedDB are required for persistence. Opening is bounded at 15 seconds; failed/stale connection attempts do not permanently poison later opens. When storage is blocked, the UI explains that nothing can be saved; an unsaved test is still possible in a secure context.
- Saved inputs are masked by default. They can be revealed explicitly. Saving never calls the provider; testing never saves a draft. Only the chosen provider's details are sent on explicit Test; explicit Image/Video generation separately uses that provider's saved connection. Checks for a user-started/resumed video job read its original provider's saved key anew.
- Changing providers retains each independent saved connection. Deletion removes only the chosen provider's device record, not the provider-side API key, credentials on another device, or separate Gallery files. Clearing site data removes the vault.
- A metadata-only BroadcastChannel message updates other open tabs and invalidates stale editors/tests and in-flight image generation, video submissions/checks, and video retrievals. No key or Account ID appears in a broadcast.
- Test results are session-local, not persisted as proof of a current connection. Editing, switching, saving, deleting, and refreshing invalidate them; cancelled/stale replies cannot mark new details as verified.

**Security limitation:** this is not a password-locked or hardware-backed vault. Same-origin JavaScript can ask the browser to use the locally stored CryptoKey. Encryption at rest does not protect against XSS, malicious extensions, a compromised browser profile, or someone using the unlocked device. Use least-privilege provider tokens, trusted devices, and HTTPS. The Settings credential fields have no native form names; production blocks native form submissions and iframe embedding, has a self-only CSP, and does not cache HTML. The deployment operator/TLS edge sees transient forwarded credentials and must be trusted; do not add third-party scripts to pages that can access this vault. [Device Gallery](device-gallery.md) uses a separate IndexedDB database for completed output files/prompts; those are not encrypted or synced, and contain no credential fields.

## Verification

Automated tests use intentionally fake fixtures and mocked provider fetches. Connection-test suites verify exact official URLs/authentication, no inference calls from tests, invalid inputs, body limits and deadlines, sanitized error paths, independent encrypted device records, persistence, deletion, cross-tab updates, and cancellation races. They never load real keys from the environment or contact provider APIs.

A real-account smoke test requires the user's own key and outbound access from the deployment to `api.fal.ai`, `api.replicate.com`, and `api.cloudflare.com`. Environments that block those hosts will correctly return an unreachable-provider result; that is not evidence of an invalid key.

For the full review and operating checklist, see [security review](security-review.md) and [step-by-step deployment](deployment.md).
