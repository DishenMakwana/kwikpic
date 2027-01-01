# Page Doc: Google Photos Sync (`/google-photos`)

> **Parent Feature:** [Google Photos Sync (`google-photos-sync`)](../features/google-photos-sync/README.md) · **Last Verified:** 2026-12-29

---

## 1. Route, Entrypoint & Implemented Features

| Property | Value |
| :--- | :--- |
| **URL Route** | `/google-photos` |
| **Entrypoint File** | [frontend/src/app/google-photos/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/google-photos/page.tsx) |
| **Dynamic Mode** | `export const dynamic = "force-dynamic";` |
| **Loading Skeleton** | [frontend/src/app/google-photos/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/google-photos/loading.tsx) -> `<GooglePhotosSkeleton />` (`PageSkeletons.tsx`) |
| **URL Search Params** | OAuth callback params `?code=...&state=...&scope=...` (consumed once and stripped via `window.history.replaceState`) |
| **Primary Client View** | [GooglePhotosPageClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/GooglePhotosPageClient.tsx) -> [GooglePhotosSyncCard.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/GooglePhotosSyncCard.tsx) |
| **SSR Parallel Fetch** | `Promise.all([getLibraryStats().catch(() => null), getGoogleAccountsData().catch(() => null)])` |

**Concrete Implemented Features:**
- Two-tab sync console (**Google Picker** default tab + **Google Takeout Import** tab).
- **Google Picker Multi-Account OAuth Flow:** Connect multiple Google accounts (requires `KWIKPIC_GOOGLE_CLIENT_ID` & `KWIKPIC_GOOGLE_CLIENT_SECRET`), store per-account tokens & synced IDs under `backend/data/google_accounts/`, create Picker sessions (`POST /api/google/picker/session`), download photos with `ThreadPoolExecutor(max_workers=6)`, set file mtimes from `createTime`, and auto-trigger `indexer.start_scan(dest_root, source="google_photos")`.
- **Google Takeout Import:** Accepts folder path, single `.zip`, or directory containing `takeout-*.zip`; deduplicates via SHA-256 (pre-hashing existing destination files so re-imports are idempotent); matches sidecar JSONs (`.json`, `.supplemental-metadata.json`, `-edited` suffix, and 36-char prefix truncation fallback); merges `DateTimeOriginal` / GPS EXIF into JPEGs when missing; sets file mtime; auto-triggers face indexing.
- Live dual progress monitoring: polls `/api/google-takeout/status` (`1500 ms`), polls `/api/google/picker/status` (`1000 ms`), subscribes to SSE `/api/index/events` (filtering `data.source === "google_photos"`), and polls `/api/stats` (`1000 ms`) while indexing runs as a proxy-buffering fallback.
- Disconnect account confirmation via `<ConfirmDeleteModal />` (removes OAuth token file, leaves local library photos intact).

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
  subgraph EXT["Google APIs / Local Disk"]
    OAUTH["accounts.google.com / oauth2.googleapis.com"]
    PICKER["photospicker.googleapis.com/v1"]
    ZIP["Takeout Folder / .zip + .json sidecars"]
  end

  subgraph BE["FastAPI Backend"]
    GP_SVC["google_picker.GooglePickerService"]
    TO_SVC["takeout_importer.TakeoutImporter"]
    IDX["indexer.FolderIndexer (source='google_photos')"]
    FILES["backend/data/google_accounts/*.json"]
  end

  subgraph SSR["Next.js SSR (google-photos/page.tsx)"]
    SVC_ACC["googlePhotosService.getGoogleAccountsData()"]
    SVC_ST["statsService.getLibraryStats()"]
  end

  subgraph UI["Client Components"]
    PAGE["GooglePhotosPageClient.tsx"]
    CARD["GooglePhotosSyncCard.tsx"]
    SSE["EventSource /api/index/events"]
  end

  OAUTH <--> GP_SVC <--> FILES
  PICKER <--> GP_SVC
  ZIP --> TO_SVC
  GP_SVC -->|"downloaded > 0"| IDX
  TO_SVC -->|"imported_files > 0"| IDX
  GP_SVC --> SVC_ACC --> PAGE --> CARD
  SVC_ST --> PAGE
  IDX --> SSE -->|"source === 'google_photos'"| CARD
```

---

## 3. Function-by-Function Deep Walkthroughs

### 3.1 `GooglePickerService` (`backend/app/services/google_picker.py`)
- **OAuth Scopes:** `https://www.googleapis.com/auth/photospicker.mediaitems.readonly https://www.googleapis.com/auth/userinfo.email`
- **CSRF State:** `create_auth_url` generates `secrets.token_urlsafe(24)` stored in `_pending_states`; `exchange_code` validates and discards it.
- **Token Refresh:** `_get_valid_access_token` checks `time.time() < expires_at` (stored with `-60s` safety buffer); automatically refreshes using `refresh_token` when expired.
- **Download & Deduplication (`_run_picker_sync`):**
  1. Loads `{safe_email}_synced.json` into `synced_ids: set[str]`.
  2. Paginates `GET /v1/mediaItems?sessionId=...&pageSize=100`; skips items where `type != "PHOTO"`, `baseUrl` is missing, or `item_id in synced_ids`.
  3. Downloads full quality (`{base_url}=d`) across `ThreadPoolExecutor(max_workers=6)` into `{dest_root}/{YYYY}/{MM}/{filename}` (appending `_{counter}` on collision after reserving path via `.touch()` under `path_lock`).
  4. Sets file `atime`/`mtime` via `os.utime` from `createTime`.
  5. Writes updated sorted `synced_ids` back to disk and schedules `indexer.start_scan(str(dest_root), source="google_photos")` on the saved asyncio event loop.

### 3.2 `find_sidecar_json`, `parse_takeout_metadata`, `apply_metadata_to_file` (`takeout_importer.py`)
- **Sidecar Resolution Precedence ([takeout_importer.py:39](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/services/takeout_importer.py#L39)):**
  1. `{name}.json`
  2. `{name}.supplemental-metadata.json`
  3. `{stem}.json`
  4. `{stem}.supplemental-metadata.json`
  5. If stem ends with `"-edited"`: strips `"-edited"` and checks `{orig_name}.json` and `{orig_name}.supplemental-metadata.json`.
  6. Truncation fallback (Google truncates ~46 chars): first `.json` in `parent` whose name starts with `name[:36]` (when `len >= 8`).
- **Metadata Extraction:**
  - Timestamp: `photoTakenTime.timestamp`, fallback `creationTime.timestamp`.
  - GPS: `geoDataExif`, fallback `geoData` (skips exact `(0.0, 0.0)`).
  - Also extracts `favorited` and `description`.
- **EXIF Injection (`apply_metadata_to_file`):** For `.jpg`/`.jpeg`, injects missing `0x9003`/`0x9004`/`0x0132` dates and `0x8825` GPS IFD (DMS rational scaled by `10000`) and saves with `quality=98`. Always updates file `mtime` via `os.utime` when `taken_ts` is present.

### 3.3 `TakeoutImporter._run_import`
- Extracts `.zip` (or all `takeout-*.zip` when no supported image files exist in folder) into a `TemporaryDirectory` cleaned up in `finally`.
- Pre-hashes all existing supported files in `dest` with SHA-256 (`1 MiB` chunks) so re-imports are idempotent.
- Copies unique files into `{dest}/{YYYY}/{MM}/`, merges metadata, and calls `indexer.start_scan(str(dest), source="google_photos")`.

---

## 4. UI-to-Code Lineage Matrix

| Visible UI Element | Component | DTO Field | Calculating Function | Raw Source / API |
| :--- | :--- | :--- | :--- | :--- |
| Config warning banner | `GooglePhotosSyncCard` | `configured` | `google_picker.is_configured()` | `KWIKPIC_GOOGLE_CLIENT_ID` / `SECRET` |
| Picker tab count | `GooglePhotosSyncCard` | `accounts.length` | `google_picker.list_accounts()` | `backend/data/google_accounts/*.json` |
| Per-account synced count | `GooglePhotosSyncCard` | `acc.synced_count` | `len(json.loads(*_synced.json))` | `GET /api/google/accounts` |
| Picker progress bar | `GooglePhotosSyncCard` | `pickerSyncStatus.downloaded / total_items` | `_run_picker_sync` | `GET /api/google/picker/status` |
| Takeout summary line | `GooglePhotosSyncCard` | `imported_files`, `skipped_duplicates`, `metadata_merged` | `TakeoutImporter._run_import` | `GET /api/google-takeout/status` |
| Indexing progress bar | `GooglePhotosSyncCard` | `indexProgress.processed / total` | `FolderIndexer` (`source="google_photos"`) | SSE `/api/index/events` + `/api/stats` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** Consumes `?code=...&state=...&scope=...` once (guarded by `handledOAuthRef`), calls `completeGoogleAuth`, then strips all three params via `window.history.replaceState`.
- **SSR Cache:** `googlePhotosService.ts` caches `GET /api/google/accounts` in `getGlobalCache("googleAccounts:data")` with TTL `CACHE_TTLS.peopleMs` (`3_600_000 ms` / 1 hour).
- **Client Cache Invalidation:** `syncGooglePickerSession` calls `invalidateCache(undefined, "all")` after starting sync.
- **Note on `googleAccounts` invalidation:** `api/cache/invalidate/route.ts` clears `googleAccounts` only when `scope === "all"` (`clearAllGlobalCaches()`).
- **PostgreSQL Materialized Views:** **None** (`mvs: []`).

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT mix local folder scan events with Google Photos scan events:** Always filter SSE events by `data.source === "google_photos"` inside `GooglePhotosSyncCard` (and `!== "google_photos"` inside `FolderScanner`).
- **Do NOT run two Takeout imports or two Picker syncs concurrently:** Both services reject concurrent runs (HTTP `409` / `400`).
- **Do NOT remove `handledOAuthRef`:** React Strict Mode double-invokes effects and Google OAuth codes are single-use.
- **Do NOT commit `backend/data/google_accounts/` or `.env`:** Contains live OAuth access and refresh tokens.
- **Do NOT overwrite existing EXIF dates/GPS:** `apply_metadata_to_file` checks `0x9003 not in exif and 0x0132 not in exif` and `0x8825 not in exif` before writing.

---

## 7. Extension Playbook & Source References

1. To customize the default destination directory, set `KWIKPIC_GOOGLE_PHOTOS_DIR` in `backend/.env` (defaults to `Path.home() / "Documents" / "personal" / "Photos"`).
2. To add video support to Takeout/Picker, note `google_picker.py` currently filters `media_type != "PHOTO"` and `indexer.py` scans only `settings.supported_extensions`.
3. Verify with `cd frontend && npm run lint && npx tsc --noEmit && bun x knip && npm run build` and `cd backend && uv run pytest -v`.

| File | Responsibility |
| :--- | :--- |
| [frontend/src/app/google-photos/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/google-photos/page.tsx) | SSR entrypoint loading stats and Google accounts |
| [frontend/src/app/google-photos/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/google-photos/loading.tsx) | Route loading boundary (`<GooglePhotosSkeleton />`) |
| [frontend/src/components/GooglePhotosPageClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/GooglePhotosPageClient.tsx) | Layout shell hosting sidebar and sync card |
| [frontend/src/components/GooglePhotosSyncCard.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/GooglePhotosSyncCard.tsx) | OAuth callback, Picker & Takeout tabs, SSE/poll progress |
| [frontend/src/lib/googlePhotosService.ts](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/lib/googlePhotosService.ts) | SSR cache service for `/api/google/accounts` |
| [backend/app/services/google_picker.py](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/services/google_picker.py) | Multi-account OAuth + Photos Picker API download worker |
| [backend/app/services/takeout_importer.py](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/services/takeout_importer.py) | Takeout ZIP extraction, SHA-256 dedupe, JSON EXIF merge |
| [backend/app/main.py:2018-2086](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L2018-L2086) | `/api/google-takeout/*` and `/api/google/*` routes |
