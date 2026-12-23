# Vexa

**Your imagination. Your API key.** A mobile-friendly, bring-your-own-key image and video studio. Users pay their AI provider directly—there are **no app credits, payments, subscriptions, or Vexa accounts**.

**Deployment:** [step-by-step hosting guide](docs/deployment.md) · **Security:** [review, fixes, and remaining risks](docs/security-review.md)

## Live features

### Image

- Prompt editor with ideas/reset, provider picker, supported model picker, and model-aware aspect ratios.
- **Generate one image** using the selected provider's device-saved connection. No automatic tests, retries, batch requests, or cross-provider fallbacks.
- Honest loading/progress, stop-waiting control, stale-response protection, decoded image preview, actual dimensions, expanded view, and **Download image**.
- Clear, separate errors for invalid keys, insufficient provider balance, rate limits, exhausted allowance, missing permissions, input refusal, timeouts, and unavailable providers.
- Models are listed **only in `shared/image-models.ts`**, used by both browser and backend. Official model/schema links are included there.
- Completed original files save automatically to this device’s Gallery. The studio shows the local save status; a failed follow-up preserves the previous image. No backend media storage.

| Provider | Enabled image models | UI aspect ratios |
| --- | --- | --- |
| fal.ai | FLUX.1 Schnell, FLUX.1 Dev | 1:1, 4:5, 16:9 |
| Replicate | FLUX.1 Schnell, FLUX.1 Dev | 1:1, 4:5, 16:9 |
| Cloudflare Workers AI | FLUX.1 Schnell; Lucid Origin | Schnell: 1:1 only; Lucid: all three |

The model list is curated provider support, not a promise of account entitlement, balance, plan, or current uptime. Model-specific payloads and official references reviewed **2026-12-23** are documented in [Image generation](docs/image-generation.md).

### Video

- Prompt, **optional local starting image**, provider/model picker, supported duration, and text-only aspect ratios.
- **fal.ai and Replicate only**, with Kling 2.5 Turbo Pro (5/10 seconds) and Kling 3.0 Standard (3/5/10/15 seconds). Cloudflare remains supported for images and Settings, not video generation.
- One authoritative video catalog: **`shared/video-models.ts`**. It pairs real text/image endpoints and defines supported options/defaults. All clips are silent; audio is explicitly off on Kling 3.
- Real asynchronous provider jobs: queued → rendering → retrieving, elapsed time, and queue estimates when supplied. No fake percentages or automatic generation retries.
- Pause/resume checks for the **same job**; safe recovery after network errors; retry output retrieval without paying for another generation.
- MP4 playback, expanded view, and **Download video**. A previous clip remains downloadable if the next request fails.
- PNG/JPEG starting frames up to **1 MiB**, at least 300×300 and at most 4,096 pixels per edge. Framing follows the image; no unsupported aspect override is sent.
- Completed MP4 files save to the device Gallery. Starting frames and pending job references remain page-memory only, with no backend job/key/media store. **Pausing is not provider cancellation.**
- Protocol, limits, privacy, and official API references: [Video generation](docs/video-generation.md).

### Settings

- Choose **fal.ai**, **Replicate**, or **Cloudflare Workers AI**.
- Add, update, reveal/hide, explicitly test, and confirm deletion of each independent connection.
- fal.ai needs its full API key. Replicate needs an API token. Cloudflare needs a scoped API token **and Account ID**.
- Credentials persist **only in this browser’s encrypted IndexedDB**, including after refresh. No plaintext localStorage/sessionStorage copy or backend synchronization.
- Saving never sends a key; read-only testing never saves a draft. Passing a test does **not** prove generation permission, balance, or access to every model.
- Official key/token, pricing, and API documentation links for each provider.
- Separate provider modules, safe errors, cancellation, and metadata-only cross-tab updates.
- Full credential/permissions documentation: [Provider connections](docs/provider-connections.md).

### Gallery

- **Actual image and video files**, saved automatically on this device after a successful generation—not expiring provider links.
- View images, play videos, inspect prompts/model details, download the exact originals, and confirm deletion of individual results.
- Newest first, image/video filters, real counts/byte totals, lightweight local previews, and paged cards.
- Saved files survive refresh and remain usable without a provider key or connection. Deleting an API key does not remove Gallery; clearing a studio canvas keeps saved files.
- Storage-full/blocked warnings never claim a file was saved. Temporary files remain downloadable across app tabs, with **local retry** that does not generate or charge again.
- Separate browser IndexedDB database; **no server gallery, cloud upload, account, or sync**. Media/prompts are not encrypted. Browser storage eviction/site-data clearing can remove them: download important backups.
- New completed results are saved from this version onward; previous page-memory-only results cannot be recovered retroactively. Pending jobs and starting frames are not persisted.
- Storage design, privacy, and recovery behavior: [Device Gallery](docs/device-gallery.md).

Bundled inspiration artwork remains clearly labeled as an example, never a session generation. There are no app accounts, credits, payments, or subscriptions.

## Provider keys and generation costs

**Generating images or video may cost money.** Each provider bills the user's provider account directly; Vexa does not sell credits or collect provider payments. Prices depend on the selected model, duration/output options, and provider plan. The Image/Video forms show a cost warning and the selected provider's pricing links **before Generate**. Saving a connection or opening a pricing link does not start generation.

| Provider | Get/manage a key or token | Current official pricing |
| --- | --- | --- |
| fal.ai | [API keys](https://fal.ai/dashboard/keys) | [Pricing](https://fal.ai/pricing) |
| Replicate | [API tokens](https://replicate.com/account/api-tokens) | [Pricing](https://replicate.com/pricing) |
| Cloudflare Workers AI | [API tokens](https://dash.cloudflare.com/profile/api-tokens) | [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) |

Cloudflare also needs your Account ID and appropriate account-scoped Workers AI permissions; use its [REST setup guide](https://developers.cloudflare.com/workers-ai/get-started/rest-api/). Key pages require provider login. Links were reviewed **2026-12-23**; consult current provider/model pricing instead of assuming a fixed price or free generation. Hosting Vexa can have separate infrastructure costs.

## Run locally

Requires **Node.js 22.12+** and npm. No API key or `.env` file is needed to start the app.

```sh
npm install
npm run dev
```

Open **http://localhost:5173**.

| Service | Development URL | Purpose |
| --- | --- | --- |
| React + Vite | `http://localhost:5173` | Browser-facing app |
| Express | `http://localhost:3001` | Transient connection checks + image/video proxy |

Browser code always uses relative `/api` URLs. Vite proxies to Express. Both servers bind to `0.0.0.0`, and the Vite host allowlist permits Arena’s `*.e2b.app` preview hosts.

**Use HTTPS for real credentials.** Localhost is a browser secure context for development; plain HTTP on a LAN IP is not suitable. Secure browser storage/Web Crypto is required to save and use device credentials. The vault is specific to the exact browser profile and origin: a different host, port, or HTTP/HTTPS scheme has separate saved connections.

### Optional configuration

```sh
cp .env.example .env
```

```dotenv
HOST=0.0.0.0
PORT=3001
```

For production, also set the public `APP_ORIGIN` (for example `https://studio.example.com`) to enforce browser-origin matching; omit it for the default local/Arena development setup. It is public configuration, not a provider key. The Vite proxy reads the same Express `PORT`. Change the frontend dev port in `vite.config.ts` if needed. **Do not put provider keys or Account IDs in `.env` or `VITE_*` variables.** All provider connections belong in device Settings.

### Production-style run

```sh
npm run build
npm start
```

Open **http://localhost:3001**, or the configured `PORT`. Express serves the built frontend and same-origin `/api`. Use HTTPS at the deployment edge, protect the edge-to-Node hop, and set `APP_ORIGIN` to the exact public origin. Configure a **150-second** proxy window (at least 135 seconds), 2 MiB incoming bodies, and at least 64 MiB responses; this is a small long-running Express service, not a serverless job queue.

Follow the **[step-by-step deployment guide](docs/deployment.md)** for managed Node hosting or a VM with systemd/Caddy, exact build/start/environment settings, TLS/logging controls, and no-cost launch checks. Production HTML intentionally refuses iframe embedding; open it in its own tab. No deployment has been performed by these instructions.

Allow outbound HTTPS to `fal.run`, `queue.fal.run`, `api.replicate.com`, `api.cloudflare.com`, `api.fal.ai` (connection checks), and permitted `*.fal.media` / `*.replicate.delivery` media hosts. Video also accepts fal’s documented `storage.googleapis.com/falserverless/` bucket path. Restricted sandboxes may block those hosts and correctly show an unreachable-provider error. The included automated tests need no provider access or real key.

The backend does not save or log credentials, prompts, starting frames, outputs, or job references. Completed files and prompt metadata are saved only in the browser’s separate Gallery database. Also disable/redact **hosting, reverse-proxy, APM, and debugging request-body/header capture** on credential-test and generation routes. Vexa cannot control independent infrastructure logs or provider retention policies. Do not add session replay or third-party scripts to pages with vault access.

## Using the app

1. Open **Settings**, choose your provider, and follow its official setup links.
2. Paste the key/token. Cloudflare also needs the **32-character Account ID**, not a Zone ID. Global API Keys/email authentication are not supported.
3. Optionally **Test connection**. This performs one authenticated, read-only request, without inference or saving a draft.
4. **Save on this device** encrypts the connection locally. Saved is not the same as verified. Delete removes only that browser's selected-provider record, not the key at the provider.
5. Open **Image** or **Video**. Choose a supported provider/model, enter a prompt, and click its **Generate** button to start provider inference. Video additionally offers duration and an optional starting frame.
6. For slow video jobs, watch the real status or **Pause status checks**. Resume checks the same original provider job; failed retrieval can be retried without a new generation. Removing a local job requires confirmation and does not cancel it at the provider.
7. Wait for **Full file saved on this device**, then revisit it in **Gallery** to view, download, or delete it. A **Not saved** warning means the copy is temporary: download or retry the local save before refreshing. Saving/retrying Gallery never calls inference.
8. **Download image/video** as a backup outside browser storage. Starting frames and pending video jobs remain page-memory only; leaving or refreshing loses those references, not successfully saved Gallery files.

**Important:** Stop waiting, a timeout, or losing the connection does not guarantee provider cancellation or that nothing was charged. Vexa never retries a generation automatically. Check the provider dashboard before submitting again. There is one image or one video job per deliberate Generate action. Video polling never resubmits it.

### Device storage security

Connections are encrypted at rest with Web Crypto **AES-256-GCM** and a fresh IV per write. The non-extractable encryption key also lives in this browser's IndexedDB. This is **not a password-locked or hardware-backed vault**: same-origin malicious scripts, extensions, an unlocked device, or a compromised browser may still access credentials. Use a trusted device, HTTPS, and least-privilege provider tokens. The deployment operator/TLS edge necessarily handles credentials during forwarding; only use a host you trust. Clearing site data/private sessions removes the vault; there is no backend recovery or backup. Gallery files/prompts are stored separately and are **not encrypted**; download important files as backups against browser storage eviction or clearing.

### Review and hardening

The [security review](docs/security-review.md) records the scope, fixes, tests, and remaining risks. Changes include preventing native credential-form serialization, strict bounded connection responses and safe error codes, whole-request cancellation, production anti-framing/CSP and no-cache HTML, configured browser-origin checks, and IndexedDB opening/recovery fixes. Existing fixed upstream/CDN allowlists, no redirects/forwarded cookies, stateless request handling, device-only storage, and static error messages are retained.

This is not a security guarantee: same-origin scripts/extensions, an unlocked/compromised browser, a compromised deployment, or infrastructure payload logging can expose credentials. Origin checks are not authentication and built-in process-wide caps are not a distributed abuse-control service. See the deployment checklist before exposing a public instance.

## Project structure

```text
shared/
├── image-models.ts, image-errors.ts # Image allowlist and safe errors
└── video-models.ts, video-errors.ts # Video provider/model/duration allowlist and safe errors
client/
├── index.html
├── public/                        # Self-hosted example artwork and favicon
└── src/
    ├── App.tsx, main.tsx
    ├── styles.css, styles.mobile.css, styles.settings.css, styles.image.css, styles.video.css, styles.gallery.css
    ├── components/                # Live image/video forms/canvases, previews, shell, dialogs
    ├── context/StudioContext.tsx   # Local connections, provider selection, cross-tab metadata
    ├── context/GalleryContext.tsx  # Device result capture, save/retry, cross-tab media metadata
    ├── hooks/                     # Image/video operations, fresh vault access, pause/cancellation, blob lifecycle
    ├── lib/
    │   ├── image-api.ts            # Credential-bearing image request; binary result
    │   ├── video-api.ts, video-input.ts # Async video calls and local starting-image validation
    │   ├── connection-api.ts       # Explicit transient tests
    │   ├── device-vault.ts         # Encrypted browser-only credentials
    │   ├── gallery-store.ts, gallery-preview.ts # Atomic local files and optional thumbnails
    │   ├── api.ts                 # Static connection error class
    │   └── providers.ts           # Provider registry + inspiration prompts
    ├── providers/                 # Separate fal, Replicate, Cloudflare setup modules
    └── pages/                     # Live Image, Video, Gallery, Settings
server/
├── index.ts, app.ts, security.ts   # Same-origin service, public-origin checks, production CSP/headers
├── routes.ts                      # Health and live image/video routes
├── image-generation.ts            # Validation, request scope, deadlines, concurrency/rate caps
├── image/                         # Bounded HTTP, raster output, safe media fetching
├── video-generation.ts            # Stateless submit/status/output routes with bounded work
├── video/                         # Separate fal/Replicate video adapters, HTTP and MP4 validation
├── connection-tests.ts            # Read-only connection checks
└── providers/                     # Separate provider tests + image generation adapters
docs/
├── image-generation.md            # Image schemas, contract, privacy
├── video-generation.md            # Async jobs, starting frames, billing and pause/resume
├── device-gallery.md              # Device files, local save/retry, quota and deletion
├── provider-connections.md        # Credential checks, official links, vault threat model
├── security-review.md             # Review findings, fixes, tests, and residual risks
└── deployment.md                  # Step-by-step Node/HTTPS deployment and launch checks
tests/                            # Mocked API/vault/adapters + desktop/mobile browser tests
```

All full source, dependency locks, TypeScript/Vite/Playwright configs, and `.env.example` are included. Dependencies, builds, screenshots, and test artifacts are Git-ignored. Tiny synthetic raster and MP4 test fixtures are included; no generated user content or credentials belong in Git.

## API

- **`GET /api/health`**: `{ "status": "ok", "mode": "studio", "capabilities": { "image": true, "video": true, "connectionTests": true } }`.
- **`POST /api/providers/:provider/test`**: JSON `{ "apiKey": "user-entered-token" }`, plus `accountId` for Cloudflare. Read-only fixed upstream call; safe JSON result, never raw profile/error data. See [connection contract](docs/provider-connections.md).
- **`POST /api/generate/image`**: JSON `{ "provider": "fal", "model": "fal-ai/flux/schnell", "prompt": "A sunlit greenhouse.", "aspectRatio": "1:1", "credentials": { "apiKey": "user-entered-key" } }`. Cloudflare additionally requires `credentials.accountId`. Returns bounded binary PNG/JPEG/WebP or a static JSON error. See [full image contract](docs/image-generation.md).
- **`POST /api/generate/video`**: one async video submission, accepting supported provider/model/prompt/duration/aspect ratio, fresh credentials, and an optional inline first frame. Returns `202` with a safe job reference.
- **`POST /api/generate/video/status`**: fresh credentials and the original provider/model/job ID; returns sanitized real status without creating work.
- **`POST /api/generate/video/output`**: retrieves that completed job’s bounded binary MP4; never generates another clip. See [video contract](docs/video-generation.md).

Gallery has **no API routes**: it uses local IndexedDB, not a server media database. No key is accepted in query strings. The backend has no connection-storage/retrieval/delete endpoint, media database, or credential cache. Unknown models, unsupported ratios/durations, extra generation fields, and arbitrary caller URLs are rejected. Redirects, arbitrary-URL proxying, and automatic generation retries are disabled; API responses use `no-store`.

## Checks

```sh
npm run typecheck
npm test
npm run build
```

Desktop and mobile browser tests:

```sh
npx playwright install chromium
npm run test:e2e
```

Tests use **fake credentials and mocked provider responses**. No real keys are loaded from environment files and no live provider requests/inference are made. Coverage includes provider-specific model payloads, asynchronous prediction polling, raster/media limits, sanitized key/balance/rate errors, deadline/disconnect behavior, vault encryption/persistence/isolation, real browser image/MP4 downloads, async status/pause/resume/slow-job behavior, optional-frame validation, original-provider credential isolation, same-job retrieval retries, cancellation/stale results, cross-tab deletion, device Gallery persistence/original-byte downloads/deletion/quota retries/cross-tab updates, bounded/aborted connection responses, origin/frame/cache policies, native-form secret serialization prevention, official pricing/cost notices, dialog behavior, and responsive regressions.

Playwright starts the dev services if needed. A preinstalled browser can be selected with `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH`; `PLAYWRIGHT_CHROMIUM_ARGS` is an optional JSON array of launch arguments. A live-provider smoke test requires your own key and unrestricted outbound HTTPS from the deployment; never paste keys into chat, terminal commands, or test fixtures.
