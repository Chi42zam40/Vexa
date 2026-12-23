# Device Gallery

Gallery automatically saves **complete output files**, not provider URLs. New successful Image/Video results are added to this browser's IndexedDB. View, playback, download, and deletion read only those local files, so provider-link expiration, model removal, an unreachable provider, or deleting a saved API key does not break an already saved creation.

There is **no backend gallery, upload/sync endpoint, provider-history import, account, or cloud fallback**. Existing provider adapters and transient credential handling are unchanged. The app still has to load its static frontend; this is not a service-worker/PWA offline-install feature. A shell health check can run independently of Gallery, but no generation, connection test, credential read, provider URL, or provider request is needed to use a saved Gallery file.

## What saves, and when

1. Generate explicitly in Image or Video as before.
2. Only after the output has been retrieved, validated, and accepted by the current operation is its Blob captured for Gallery. Aborted/stale responses, failed generations, pending job references, example artwork, and starting-image selections are not Gallery results.
3. The current studio result stays immediately downloadable while the local save runs. Its status says **Saving the full file on this device…**, not Saved.
4. The complete file and metadata commit atomically. Only then does the UI say **Full file saved on this device**.
5. A small, optional local thumbnail is created afterward. A codec, canvas, timeout, or thumbnail-quota failure does not invalidate, evict, or re-generate the original.

Image originals remain byte-for-byte PNG, JPEG, or WebP; video originals remain byte-for-byte MP4. No recompression, transcoding, new provider call, or thumbnail substitution occurs on download. The conservative existing per-output limits still apply: 10 MiB per image, 64 MiB per video. Downloading/retrying local storage is not paid inference.

Saving starts automatically for **newly completed outputs**. Files from earlier versions that only kept page-memory results cannot be recovered retroactively. Nothing is silently fetched from provider history. Pending video jobs and starting frames remain memory-only; only a retrieved completed MP4 becomes a Gallery item.

## Gallery controls

- Newest-first collection, with **All creations / Images / Videos** filters and actual counts.
- Original provider/model label, prompt, timestamp, file type/size, and available dimensions/rendered duration. Video requested duration is labeled separately from actual playback duration.
- Local thumbnails load near the viewport and are released when they leave it. Video cards do not mount dozens of hidden players.
- Initially 24 cards; **Show more results** reveals another 24. Metadata listings never load all original files into memory.
- Click a preview/prompt to view the original image or play the original video in a dialog. Closing or deleting that viewer releases its Blob URL and unmounts the player.
- **Download** reads the local original and uses a safe app-generated filename. A browser without the necessary video codec can still download the stored MP4.
- **Delete** asks for confirmation. The original, optional preview, and metadata are deleted in one transaction, with success reported only after commit. A failed delete leaves the dialog and saved file available for retry.
- **Refresh Gallery** rereads device metadata, never the provider. Metadata-only cross-tab notifications and focus/visibility refresh keep other open collections current. If an open item is deleted in another tab, its viewer closes and its URL is revoked.

Clearing a studio canvas only clears its temporary preview. It does **not delete a saved Gallery file**. Deleting a Gallery result affects only this browser's saved copy; it does not delete provider history, revoke API keys, cancel a job, or erase a file downloaded elsewhere. Deleting an API key likewise leaves Gallery intact.

## Quota, blocked storage, and honest failure handling

Browsers set storage quotas and can reject writes. Vexa never silently drops old results to make space and never claims an unsuccessful write was saved.

A failed save retains the validated file in **app memory** with a **Not saved · temporary copy** badge. It remains downloadable and viewable while switching app tabs. The studio and Gallery provide local retry controls using the **same local ID and original Blob**, so a retry cannot create duplicates or initiate another generation. After a successful retry, the result survives refresh normally.

Temporary failed-save files are lost on refresh, closing the app, or a browser crash. The UI explicitly warns about this. Download them before leaving, free storage, then retry. A temporary copy can be discarded with a separate confirmation. It is never presented as durable storage or broadcast to other browser tabs as a saved file.

Gallery storage is independent of the credential vault. Blocking Gallery writes does not turn a successful generation into a failed provider request or delete a device key. Blocking all IndexedDB can still prevent the existing key-based generation workflow, but the Settings behavior and lack of plaintext credential fallback remain unchanged.

Storage errors use static app-owned text; raw IndexedDB/browser errors are not rendered or logged. Missing or malformed file bytes produce a local read error, with no URL fallback or automatic overwrite. Readable metadata remains available to delete a damaged file. Unreadable metadata is counted and left untouched rather than silently replaced; other readable results remain usable.

## Storage layout and consistency

`client/src/lib/gallery-store.ts` owns a separate **`vexa-gallery-v1`**, version 1, database:

| Store | Contents |
| --- | --- |
| `items` | Small, versioned, strictly validated metadata records, keyed by local UUID |
| `files` | `{ id, blob }`: the complete validated output Blob |
| `previews` | `{ id, blob }`: optional small JPEG/PNG thumbnails |

The encrypted Settings database `vexa-device-v1` and its encryption key are not reused, changed, or migrated. No localStorage/sessionStorage copy is used.

The output metadata whitelist includes local ID, kind, completion time, safe filename, MIME/byte size, provider ID, historical model ID/name, prompt, requested framing, available dimensions/duration, and whether a video used a starting frame. It excludes keys, Account IDs, request/response objects, provider URLs, data URIs, job IDs, and original starting-frame files. Model labels are stored as history rather than requiring the model to remain in the current generation allowlist.

The initial metadata/file insert is atomic and idempotent per local ID. An optional later thumbnail update checks the item still exists in its transaction; late thumbnail completion cannot resurrect a deleted result. Deletion removes all three records atomically. Concurrent tabs use independent UUIDs, not a read-modify-write whole-gallery array that can clobber another result.

Database opening has a 15-second bound to accommodate slow/contended devices and reloads. Transactions have a 15-second abort deadline; aborted writes roll back. Success depends on transaction completion, not a timer. List calls load only metadata; originals are retrieved only for viewing/downloading or a local-save retry. Thumbnails are generated locally at up to 480×360, at most 256 KiB, with a five-second best-effort deadline. Temporary Blob URLs are never stored in the database and are revoked after use.

`GalleryProvider` lives above the page router so an accepted output's local save and any failed-save temporary copy can survive app-tab changes. It never retains successful full-size files in its collection state: that state is metadata only. A studio/player may still hold the current in-memory preview until cleared or unmounted.

## Privacy and durability

**Device-only does not mean guaranteed permanent or private from someone using this browser.** Gallery media, thumbnails, prompts, and metadata are **not encrypted**. API credentials retain their separate encrypted storage. Use a trusted browser/profile and HTTPS; same-origin malicious scripts, browser extensions, device access, and device/browser backups are outside this app's protection.

Storage is scoped to the exact origin and browser profile. A different domain, port, HTTP/HTTPS scheme, browser, or device has a separate Gallery. Private browsing may erase it when the session ends. Clearing site data removes it (and can separately remove that origin's API-key vault). The browser or operating system can evict local storage under pressure. There is no backend recovery or cross-device synchronization. **Download important originals as backups.** The UI's byte total is stored original+thumbnail bytes, not a claim of remaining disk space or a guarantee against eviction.

Provider processing/retention policies still apply to the original generation. Saving/deleting this local copy cannot erase provider-side data. Gallery adds no third-party scripts, CDN requests, analytics, or image/video uploads. Production CSP already allows same-origin/local Blob media, not direct browser-to-provider calls.

## Verification

`tests/gallery-store.test.ts` uses fake IndexedDB and synthetic raster/MP4 fixtures. It verifies exact persisted bytes across reopening, metadata whitelisting, all four output formats, idempotent retry, historical model compatibility, independent vault/media deletion, atomic quota rollback, failed deletes, concurrent saves, late thumbnails, malformed file/metadata handling, blocked storage, contended/timeout-bound database opens, and safe open retries.

`tests/gallery.spec.ts` uses fake keys and mocked generation responses in desktop/mobile Chromium. It checks automatic persistence, original-byte downloads from cards/viewers after reload and key deletion, actual saved MP4 playback, filters/counts, confirmations, independent deletion, quota retry without new generation, blocked-gallery recovery behavior, cross-tab updates/viewer cleanup, pagination, lazy original-file access, escaped prompts, a save continuing across app-tab navigation, and URL cleanup even when a thumbnail callback stalls. No real credential, paid generation, or provider request is needed for these tests.
