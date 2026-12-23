# Security and bug review — 2026-12-23

This is a source-code review plus automated regression testing of this checkout, **not an independent penetration test, a cryptographic audit, or a guarantee that the app has no vulnerabilities**. No real provider credential, paid generation, or live deployment was used. The deployment operator must separately review the actual host, TLS edge, logging, and access controls.

## Scope and key-handling result

Reviewed the Settings editor and provider modules, browser vault and cross-tab updates, request transports, Image/Video forms and operation hooks, Express routing/errors/limits, provider adapters and output fetching, Gallery persistence/view/download/delete, build configuration, dependencies, and deployment boundaries.

**No intentional backend credential persistence or credential logging was found in the reviewed application code.** Credentials are stored only in the browser vault and sent transiently for a user-requested test/generation or the checks/retrieval of a user-started video job. This does **not** mean the backend cannot see them: its process and any TLS-terminating infrastructure necessarily handle plaintext credentials during forwarding. A malicious/compromised app deployment could capture them.

The code does not use a server credential database, server Gallery, credential cache, request logger, analytics SDK, app-account/session system, or browser localStorage/sessionStorage copy of credentials. Server console output is limited to startup status and a generic listen error. Do not add middleware or hosting integrations that silently change these properties.

## Fixes and hardening in this review

| Area | Issue / risk | Change |
| --- | --- | --- |
| Credential form fallback | A native form submission after a JavaScript failure could serialize named secrets using the default GET method, putting them in a URL/history/edge log. | Credential fields have **no native form `name`**; forms explicitly use POST; production CSP uses **`form-action 'none'`**. Only the intended JavaScript JSON fetch sends credentials. Browser tests bypass React to verify native submission contains neither token nor Account ID. |
| Browser connection responses | Connection checks used unbounded JSON parsing and could propagate an arbitrary error-code string. Faulty proxy responses could hang, consume memory, or carry sensitive text into an error object. | A **16 KiB streamed response cap**, JSON MIME validation, an abortable **12-second whole-request deadline**, strict provider/check/date validation, own-property error-code allowlisting, and reconstruction of known success fields. Raw messages, unknown codes, and extra fields are discarded. |
| Browser cancellation | A stalled fetch/body reader could outlive cancellation if the transport did not settle; pre-cancelled operations should not invoke fetch at all. | Shared abort-aware waiting for connection/image/video transport and image body reads; explicit preflight abort checks; regression tests for stalled fetches/bodies and pre-cancelled operations. This stops local waiting, **not provider billing/work**. |
| Cross-origin browser driving | Blocking only `Sec-Fetch-Site: cross-site` did not also reject same-site sibling origins or explicitly bind requests to the configured public origin. | Reject cross-site/same-site Fetch Metadata and a present mismatched `Origin` when **`APP_ORIGIN`** is configured. Validate the configuration without echoing its value. Do not infer a trusted origin from Host/forwarded headers. No CORS is enabled. This is browser hardening, **not authentication**. |
| Production clickjacking | Production HTML could be embedded by another site. | CSP **`frame-ancestors 'none'`**, **`X-Frame-Options: DENY`**, plus disabled unneeded browser permissions. Development remains embeddable for the Arena preview. |
| Caching/referrers | Credentials/media should not reach cache layers or referrers. | Preserve API `no-store` and no incoming-cookie/header forwarding; explicitly suppress fetch referrers and set production HTML to `no-store`. Static dotfiles are denied. Existing `nosniff`, self-only script/connect CSP, and `Referrer-Policy: no-referrer` remain in place. |
| Vault opening/recovery | A synchronous IndexedDB permission failure could poison a cached open promise; a five-second open deadline could misclassify a delayed but healthy browser; old callbacks could affect a newer connection. | Sanitize synchronous failures, permit a bounded **15-second** open, clear rejected connections for retry, and scope close/blocking/termination cleanup to the owning connection. Test delayed, blocked, stale-open, and permission-recovery cases. No encryption format or plaintext fallback was introduced. |
| Dialog behavior | Clicking a dialog's own padding could be mistaken for clicking its backdrop; native Escape and controlled close could overlap. | Distinguish outside-bounds backdrop clicks and handle Escape through controlled state. Desktop/mobile regressions cover padding, repeated opens, Escape, and backdrop closing. |
| Billing transparency | Provider setup links did not include all pricing pages and generation controls did not give a sufficiently explicit cost warning. | Centralized official **key/token and pricing links** for all three providers; a selected-provider **“Generating … may cost money”** notice before Image/Video Generate, direct-provider billing, cancellation/charge caveat, and pricing links. No potentially stale hardcoded model prices. |

The origin/frame/form changes are defense in depth. No claim is made that the previous behavior demonstrated an actual stolen key or that these measures make an untrusted host safe.

## Existing boundaries reviewed and retained

- **Device vault:** established Web Crypto AES-256-GCM encryption, fresh IV per write, provider/version binding, a local non-extractable CryptoKey, independent provider records, masked editor, no plaintext fallback/server sync. Functional tests check persistence/isolation/failure behavior; they do not assess cryptographic hardness.
- **Explicit use:** saving/choosing providers/pricing links never runs inference or an automatic connection test. Test is read-only and may use an unsaved draft. Video status/output calls use the **original job provider's current saved key**, not the currently selected provider's key. Editing/deleting/cross-tab changes cancel stale operations.
- **Same-origin transport:** relative `/api` POST JSON; no provider secret in browser URLs; `credentials: omit`, `redirect: error`, `cache: no-store`, `referrerPolicy: no-referrer`. No arbitrary browser-supplied upstream URL is accepted.
- **Stateless Express:** strict field/model/provider/account/job validation, small body limits, fixed application-owned errors, no raw upstream messages/headers/stacks, request-scoped credentials and cancellation/deadlines. Clearing JavaScript references is not physical memory erasure.
- **Fixed upstreams:** credentials go only to provider adapters' constructed HTTPS API URLs. Incoming Authorization/cookies/custom headers are not forwarded. Redirects/retries are disabled. Status URLs are rebuilt from validated model/job IDs rather than trusting response URLs.
- **Media boundary:** output URLs are restricted to provider CDNs (and fal's specific Google Storage bucket path); CDN requests carry **no key, cookie, or incoming headers**. Passive PNG/JPEG/WebP and MP4 are size/container/signature checked. No SVG/HTML is returned as generated media. These checks are not a malware scanner or a complete codec decoder.
- **Resource bounds:** connection checks 8 seconds / 64 KiB upstream / 30 per minute; Image 120 seconds / 10 MiB output / 20 per minute; Video submit/status 20 seconds and output 90 seconds / 64 MiB. Video caps are 10 submit, 240 status, 20 output per minute. Each workflow permits four concurrent operations. Counters are per process, contain no credential/IP registry, and are not sufficient public-host abuse protection.
- **Gallery:** only completed original Blobs and whitelisted output metadata, in a separate device database. No credential, job, starting-frame, or expiring-provider-URL persistence; no Gallery network API. Atomic original/metadata writes and deletes, optional previews, safe filenames, local retry without inference, text rendered through React rather than HTML injection, object URL cleanup, and bounded storage-open/transaction waits remain in place.
- **Build:** fonts/assets are self-hosted; production serves only `dist/client`, not source/server/environment files. `.env*`, dependencies, build/test artifacts, and scratch previews are Git-ignored; `.env.example` contains public configuration and no keys. Never add provider secrets to public assets or build variables.

## Remaining risks and operating requirements

1. **Trust the host and browser.** The locally stored encryption key is available to same-origin JavaScript. XSS, malicious updates/scripts/extensions, a compromised profile, an unlocked device, or the deployment operator can access credentials. This is not a password-locked or hardware-backed vault. CSP and local encryption do not remove this trust requirement.
2. **TLS and logs are deployment responsibilities.** Serve the app over HTTPS and protect the edge-to-Node hop. Disable/redact body/header/page-state capture in reverse proxies, hosting dashboards, APM, debug tooling, and replay products. This includes outbound HTTP tracing: Cloudflare’s required Account ID appears in its provider API path. Do not enable heap/core dumps or diagnostic snapshots containing live credential-bearing process memory on an untrusted system.
3. **The public proxy is not an authenticated multi-tenant gateway.** Headers can be omitted/spoofed by non-browser clients. No ambient/shared provider key is available to callers, but requests supplying their own keys can still consume server resources. Add appropriate hosting/network access controls and aggregate abuse limits if public; no app credits, payments, or app accounts were added.
4. **Provider billing and retention remain external.** Generation may cost money; pricing varies by model/options. Stopping/pause/timeout/restart does not guarantee cancellation or zero charges. No automatic generation retry is performed. fal's store-IO opt-out is not a guarantee of no provider/model-owner/CDN retention. Use provider history and policies.
5. **Gallery files/prompts are unencrypted and best-effort durable.** Browser/profile/origin restrictions, eviction, quota, private mode, or site-data clearing can remove them. Failed-save copies and pending video references do not survive refresh. Download backups. Never paste secrets into prompts, filenames, issues, or screenshots.
6. **Token removal is not revocation.** Delete the record to remove the device copy; revoke/rotate in the provider dashboard on exposure or when no longer needed. Prefer least-privilege, account-scoped tokens and spending controls. A successful read-only check does not guarantee generation permission, balance, or model access.
7. **Testing limits.** Provider calls in automated checks are mocked; live-account entitlements, upstream behavior, real billing, TLS/edge configuration, multi-replica load, other browser engines, and third-party infrastructure logs were not independently verified. Dependency advisory scans cover known reports at one point in time, not all vulnerabilities.

## Verification

- Typecheck and the **151 unit/API/client/storage tests** pass, including the new response-bounding, origin/header, cancellation, and storage-open regressions.
- **8 targeted desktop/mobile browser checks** pass for official links, cost notices, native submission safety, and dialog behavior. The **complete desktop/mobile suite also passes: 110/110 checks**, including all Image, Video, Settings, and Gallery regressions.
- The final dependency audit reported **0 known vulnerabilities across 209 dependencies**. Re-run `npm audit` when deploying/updating; this result is not an application-security guarantee.
- Compiled Express/client checks pass with **80 pricing/Settings responsive checks** across 320–1,920 px, configured-origin rejection, omitted cookies/referrers, native form and inline-script CSP blocking, and real browser iframe denial. Additional compiled Gallery/Video checks pass with **12 byte-exact downloads, 5 MP4 playback checks, and 194 responsive checks**. No unexpected runtime/CSP errors or direct browser-to-provider calls were observed; the deliberate CSP-block tests produced only their expected policy violations.
- The documented **`npm start`** command was also checked with `NODE_ENV=production` and a configured origin: health, HTML security/cache headers, origin rejection, and JSON API 404s pass. This is local startup verification, not a live hosting deployment. All provider transports in generation tests were mocked; no live key or paid generation was used.

Reproduce the checks using the commands in [README](../README.md#checks). See the [deployment guide](deployment.md) for HTTPS, `APP_ORIGIN`, request timeouts, payload limits, logging controls, and launch verification.

## Official provider key and pricing pages

Links reviewed **2026-12-23**. Key-management pages require the provider's login. Prices and plan limits can change; consult the provider/model page at generation time.

| Provider | Key / token management | Pricing |
| --- | --- | --- |
| fal.ai | https://fal.ai/dashboard/keys | https://fal.ai/pricing |
| Replicate | https://replicate.com/account/api-tokens | https://replicate.com/pricing |
| Cloudflare Workers AI | https://dash.cloudflare.com/profile/api-tokens | https://developers.cloudflare.com/workers-ai/platform/pricing/ |

Cloudflare additionally needs an account-scoped token and Account ID; follow the [official REST setup guide](https://developers.cloudflare.com/workers-ai/get-started/rest-api/) to choose appropriate Workers AI permissions. Model APIs/setup details are in [provider connections](provider-connections.md), [Image](image-generation.md), and [Video](video-generation.md).
