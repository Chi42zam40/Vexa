# Deploy Vexa, step by step

Vexa is **one long-running Node/Express web service** that serves both the built React app and `/api`. It is not a static-only site or a durable serverless job queue. The instructions below do not deploy anything automatically.

**Never add provider keys or Cloudflare Account IDs to hosting environment variables, `.env`, build settings, Git, or `VITE_*` variables.** Users enter them in Settings in their own browser. A deliberate test, generation, or job check sends the selected connection transiently through your server to the provider. Only operate/use a deployment you trust.

## Before you start

- Have the complete current source and `package-lock.json` in your deployment repository. When importing from Git, select the branch containing these changes; unsaved/unpushed local changes cannot reach a hosting provider.
- Choose a **long-running Node web service, container host, or VM**, with a supported Node LTS release satisfying **Node >=22.12**. This checkout was tested with Node 22.22.3. Do not expose Vite's development server in production.
- Your host and every CDN/load balancer in front of it must allow a **150-second request window** (at least 135 seconds), **2 MiB incoming requests**, and **at least 64 MiB response bodies**. An image request can block for 120 seconds; a video download can take 90 seconds. A short serverless/edge timeout or small response-size limit will break these operations.
- Start with at least **1 GiB of RAM**; **2 GiB is preferable** if several large video downloads can run concurrently. Files are bounded but buffered in memory; measure actual peak use and increase capacity or lower concurrency for your workload.
- Choose a stable public **HTTPS origin** (for example, `https://studio.example.com`). Device settings and Gallery are scoped to the exact origin and browser profile. Settle on your domain before saving connections.
- You do **not** need a database, object-storage bucket, provider master key, payment service, app accounts, or a persistent server disk for Vexa.

## Path A — managed Node web service

These settings apply to any host that satisfies the limits above; the labels in its dashboard may differ.

### 1. Create the web service

Import your repository as a **Node web service**, not a static site. Use the repository root as the root directory. Select your deployment branch and a supported Node LTS runtime meeting the version requirement.

### 2. Set the build command

```sh
npm ci --include=dev && npm run build && npm prune --omit=dev
```

Build tools are dev dependencies, so `--include=dev` is intentional even when `NODE_ENV=production`. The build typechecks the code, bundles the client into `dist/client`, and compiles the server/shared code into `dist/server` and `dist/shared`. The runtime only needs production dependencies afterward.

For local/CI checks **before** pruning, run:

```sh
npm ci --include=dev
npm run typecheck
npm test
npm run build
```

Do not configure the host to publish only `dist/client`. That would omit the required same-origin proxy.

### 3. Set runtime configuration

| Variable | Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `PORT` | Use the host's injected port; otherwise set `3001` and route traffic to it. |
| `APP_ORIGIN` | Your exact public origin, e.g. `https://studio.example.com`. No path, query, fragment, user information, or multiple origins. A trailing `/` is normalized away. |

`APP_ORIGIN` is **public configuration, not a secret**. The browser still calls relative `/api` URLs; do not set a browser-facing backend URL to `localhost`. Do not add provider credentials to these settings.

If you are using the temporary HTTPS domain assigned by the host, set `APP_ORIGIN` to that origin first; update it when enabling your final custom domain. A mismatched value intentionally rejects credential-bearing browser requests with `403 CROSS_SITE_REQUEST`.

### 4. Set the start command and health check

Start command:

```sh
npm start
```

This runs `node --env-file-if-exists=.env dist/server/index.js --serve-client` from the repository root. A `.env` file is optional; hosted runtime variables are sufficient. The process must stay running, not exit after a build.

Health-check path: **`GET /api/health`**. Expect HTTP 200 and:

```json
{"status":"ok","mode":"studio","capabilities":{"image":true,"video":true,"connectionTests":true}}
```

Health checks do not contact providers. Production HTML refuses iframe embedding as a clickjacking defense; test the public site in its own browser tab. Only the Vite development preview is intentionally embeddable.

### 5. Configure HTTPS, networking, timeouts, and caching

- Enable the host's TLS certificate and redirect HTTP to HTTPS. Keep traffic from the TLS edge to Node on loopback/a private trusted network, or use TLS on that hop too. Do not publish a plaintext credential path on the public Internet.
- Route **both `/` and `/api` to this same service**, without stripping `/api`. Do not use a separate browser origin or enable wildcard CORS.
- Set request/idle/response-header timeouts to **150 seconds** throughout the proxy chain. Ensure automatic platform timeouts are not shorter. Check response-size limits too; longer timeouts alone are not enough for 64 MiB MP4s.
- Permit 2 MiB incoming bodies at the edge. The application still enforces its tighter limits: **16 KiB** normally, **1,450 KiB** for video submission only; first frames are limited to **1 MiB decoded**. Raster outputs are limited to **10 MiB**, videos to **64 MiB**.
- **Do not cache `/api` responses or the HTML shell** at any CDN, service worker, or reverse proxy. Vexa sends `Cache-Control: no-store`; preserve it. Static versioned assets may be cached. Do not enable request retries on generation POSTs; resubmitting can create another paid job.
- Preserve the application's CSP, `X-Frame-Options`, `nosniff`, referrer, permissions, and cache headers. Add HSTS at the HTTPS edge **after** HTTPS is working reliably; do not enable subdomain/preload options unless you control their consequences.

Allow outbound HTTPS/DNS from Node to:

| Purpose | Hosts |
| --- | --- |
| fal.ai inference and video queue | `fal.run`, `queue.fal.run` |
| fal.ai read-only connection check | `api.fal.ai` |
| Replicate | `api.replicate.com` |
| Cloudflare Workers AI | `api.cloudflare.com` |
| Provider media | `fal.media` and its subdomains; `replicate.delivery` and its subdomains |
| Additional fal video output | `storage.googleapis.com`, restricted in application code to `/falserverless/` |

Never loosen the output-host allowlists to accept arbitrary user URLs. Browser requests do not go directly to provider domains.

### 6. Turn off credential capture before accepting users

Review **all layers**, not just Node logs:

- Disable request/response-body capture, authorization/cookie-header capture, APM payload recording, failed-request replay, debug proxies, and packet/payload diagnostics on the app. Apply this to all routes, including error paths.
- Disable outbound HTTP tracing/URL/header capture too: Cloudflare’s required Account ID is part of its provider API path. Upstream request bodies/headers can contain credentials, prompts, or starting frames.
- Do not add session replay, third-party analytics scripts, ad scripts, tag managers, or error tools that capture form fields/page state. Same-origin code can access this device vault.
- Avoid logging full URLs/query strings; secrets do not belong in URLs, and rejecting a bad URL cannot undo an edge log made earlier. Do not put keys in health checks, curl commands, alerts, screenshots, test traces, or support tickets.
- Keep Node/dependencies patched. Restrict SSH/admin access and protect the hosting account. The server/TLS operator can see transient credentials and must be trusted.
- Use host/network abuse protection for a publicly reachable proxy. Built-in caps are **process-wide counters**, not user authentication or a distributed rate limiter. Origin checks constrain browsers, not scripts that can omit/spoof headers. Vexa has no shared server key to steal or app-account system, but bandwidth/CPU/memory can still be abused. Browser API calls deliberately omit cookies and ambient HTTP authentication: prefer network/IP/VPN restrictions or edge request/resource limits. A cookie/login-only access gateway needs an explicit compatibility review; do not blindly enable credentialed CORS or put provider keys in URLs to work around it.

### 7. Deploy and verify without spending money

Run these against **your own public origin**; no token is needed:

```sh
curl --fail https://studio.example.com/api/health
curl -I https://studio.example.com/
curl -i https://studio.example.com/api/not-a-route
```

Confirm the health JSON above; HTML has `Cache-Control: no-store`, `Content-Security-Policy` with `frame-ancestors 'none'` and `form-action 'none'`, `X-Frame-Options: DENY`, and `Referrer-Policy: no-referrer`. The missing API route must return JSON 404, not the React HTML shell. A root `HEAD` response has no body by design.

In a clean browser profile, open the HTTPS site in its own tab:

1. Confirm **Proxy ready** and no browser mixed-content/CSP errors.
2. Check Image, Video, Settings, and Gallery on a phone-sized viewport.
3. In Settings, inspect each provider's official **key/token, pricing, and documentation** links. Clicking a link or choosing a model does not start inference.
4. Enter your own least-privilege token **in the browser only**, optionally run **Test connection**, then save. Cloudflare also needs its Account ID. This check is read-only and does not execute a model; passing it does not prove balance or generation entitlement.
5. Reload and confirm the selected saved connection remains masked. Saving alone must not cause a provider check or generation request. Delete a test connection and confirm it stays deleted after refresh.

**Only if you accept provider charges:** generate one image or a short video, wait for **Full file saved on this device**, and download it. Delete the connection, refresh, and confirm Gallery can still view/download the saved original without provider access. This is an optional paid smoke test, not part of deployment health checks. Stopping, pausing, network errors, timeouts, or deployment restarts do not guarantee cancellation/refunds; inspect provider history before generating again.

### 8. Operate and update

- Deployments can interrupt in-flight image requests or lose page-memory video references. Do not automatically replay those requests. Check provider history for existing work before retrying.
- There is no server-side credential/media backup or account recovery. Encourage users to download important Gallery files. Browser eviction, private browsing, clearing site data, or changing origin/profile can remove or hide local data. Deleting a saved key does not revoke it at the provider.
- For updates, install from the lockfile, run the tests/build above, redeploy, then repeat health/header checks. Keep the same public origin to retain access to existing browser databases. Running several replicas multiplies process-local caps; enforce aggregate limits at your hosting edge if needed.
- On suspected key exposure: revoke/rotate at the provider immediately, remove the local connection, inspect and correct logging/injected scripts/host access, and only then save a replacement key. Do not ask users to send you the key.

## Path B — a VM with Node and an HTTPS reverse proxy

The same build/runtime settings work on a VM. The following is an example, not a provisioning script. Install a supported Node LTS runtime and Caddy from their official distribution instructions, point your DNS A/AAAA records to the VM, and allow inbound **80/443 only** for the app (plus restricted administrative access).

1. Place the source at `/srv/vexa`, install/build with the commands above, and give a dedicated unprivileged `vexa` service user read access to the source, `dist`, and production dependencies. The service needs no writeable application data directory.
2. Create `/etc/vexa.env` containing **public configuration only**:

   ```ini
   NODE_ENV=production
   HOST=127.0.0.1
   PORT=3001
   APP_ORIGIN=https://studio.example.com
   ```

   Loopback is intentional **only in this VM example**, where Caddy runs on the same machine. Container/managed-service and Arena preview listeners must use `0.0.0.0`.

3. Create a systemd service at `/etc/systemd/system/vexa.service` (adjust the Node path if it is not `/usr/bin/node`):

   ```ini
   [Unit]
   Description=Vexa studio
   After=network-online.target
   Wants=network-online.target

   [Service]
   Type=simple
   User=vexa
   Group=vexa
   WorkingDirectory=/srv/vexa
   EnvironmentFile=/etc/vexa.env
   ExecStart=/usr/bin/node /srv/vexa/dist/server/index.js --serve-client
   Restart=on-failure
   RestartSec=5
   TimeoutStopSec=150
   NoNewPrivileges=true
   PrivateTmp=true
   ProtectSystem=strict
   ProtectHome=true
   UMask=0077
   LimitCORE=0

   [Install]
   WantedBy=multi-user.target
   ```

4. Use a Caddy site configuration like this (replace the domain everywhere):

   ```caddyfile
   studio.example.com {
       request_body {
           max_size 2MiB
       }
       reverse_proxy 127.0.0.1:3001 {
           transport http {
               dial_timeout 10s
               response_header_timeout 150s
               read_timeout 150s
               write_timeout 150s
           }
       }
       # No access-log directive or request-body/header logging plugins.
       # Preserve the app's security/cache headers; never cache /api here.
   }
   ```

   Caddy obtains/renews the HTTPS certificate and redirects HTTP when DNS/ports are correct. Review global Caddy settings too: do not enable debug/payload logging, and review operational error logs for sensitive URL/header capture. If another load balancer/CDN sits in front, apply the same TLS/timeouts/body/caching/logging rules there as well.

5. Validate and start (administrative commands on **your** VM):

   ```sh
   sudo systemctl daemon-reload
   sudo systemctl enable --now vexa
   sudo caddy validate --config /etc/caddy/Caddyfile
   sudo systemctl reload caddy
   ```

6. Run Step 7's health/header/browser checks against the public HTTPS origin. Do not open port 3001 to the public Internet. For an update, build/test the new source, then `sudo systemctl restart vexa`; do not run Vite as the service.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `403 CROSS_SITE_REQUEST` in the app | `APP_ORIGIN` must match the exact browser origin, including a nondefault port. Avoid separate frontend/API origins and sibling-subdomain calls. Do not derive allowed origins from untrusted forwarded headers. |
| Storage unavailable | HTTPS/secure context, IndexedDB permissions, profile restrictions, disk space. No plaintext fallback exists. The initial storage-open wait is bounded at 15 seconds. |
| Proxy offline / HTML where JSON was expected | Deploy/run the Node service, route `/api` to it unchanged, and disable HTML SPA fallbacks on API paths. |
| Provider unreachable | Outbound DNS/HTTPS firewall restrictions, not necessarily an invalid key. Verify the allowlist above. |
| Image/output request ends at a consistent short interval | An edge/serverless/idle timeout is shorter than 150 seconds; inspect every hop. Do not blindly click Generate again. |
| Small results work, larger videos fail | Proxy response-size/bandwidth/memory limits; app permits MP4 up to 64 MiB. |
| CSP/frame error in a hosting dashboard preview | Open the production app directly in a new tab. Production framing is intentionally blocked. |
| Empty Gallery after changing domain/profile | Device storage is origin/profile-specific. Return to the old origin/profile and download backups; there is no backend sync. |

See [security review and remaining risks](security-review.md), [provider connections](provider-connections.md), and [Gallery storage](device-gallery.md) before opening a deployment to others.

## Reference documentation

- [Node 22 CLI environment-file behavior](https://nodejs.org/docs/latest-v22.x/api/cli.html#--env-file-if-existsfile)
- [Caddy reverse proxy and HTTP transport timeouts](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#the-http-transport)
- [Caddy request-body limits](https://caddyserver.com/docs/caddyfile/directives/request_body)

The Node/Express build/start path was verified locally. The optional systemd/Caddy example was checked against the official configuration references; it was not installed or deployed to a VM in this review. Validate it on your own host before routing public traffic.
