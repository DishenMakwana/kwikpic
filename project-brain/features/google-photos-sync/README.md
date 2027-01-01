---
name: google-photos-sync
description: Multi-account Google Photos ingestion via OAuth + Google Photos Picker API and Google Takeout archive importer with JSON sidecar EXIF/GPS merging, SHA-256 deduplication, and automatic face indexing. Use when working on /google-photos, google_picker.py, takeout_importer.py, or /api/google* endpoints.
status: Verified
routes: ["/google-photos"]
apis: ["POST /api/google-takeout/import", "GET /api/google-takeout/status", "GET /api/google/accounts", "POST /api/google/auth/start", "POST /api/google/auth/callback", "DELETE /api/google/accounts/{email}", "POST /api/google/picker/session", "POST /api/google/picker/sync", "GET /api/google/picker/status"]
tables: ["synced_folders", "photos", "faces", "photo_embeddings"]
mvs: []
last_verified: "2026-12-29"
---

# Feature: Google Photos Sync (`google-photos-sync`)

## Scope & Boundaries

- **Use when:**
  - Editing `/google-photos`, `GooglePhotosPageClient`, `GooglePhotosSyncCard`, or `googlePhotosService`.
  - Modifying `backend/app/services/google_picker.py`, `backend/app/services/takeout_importer.py`, or `/api/google*` / `/api/google-takeout/*` handlers.
- **Do NOT use when:**
  - Editing local folder scanning or tree previews unrelated to Google imports (see [photo-library-and-lightbox](../photo-library-and-lightbox/README.md)).
  - Changing face recognition models or CLIP backfill jobs.

## A. Feature Overview & Page Docs

Google Photos Sync provides two complementary ingestion paths into `settings.google_photos_dir` (default `~/Documents/personal/Photos`):
1. **Google Photos Picker API (`picker` tab):** Multi-account OAuth 2.0 connection using `photospicker.mediaitems.readonly` + `userinfo.email`. Users launch Google's official Picker UI, select photos/albums, and download full-resolution originals in parallel (`6` workers), deduplicated by tracked media IDs.
2. **Google Takeout Importer (`takeout` tab):** Imports an extracted folder, single `.zip`, or directory of `takeout-*.zip` archives, deduplicates via SHA-256, merges sidecar `.json` dates/GPS into JPEG EXIF + file `mtime`, and auto-triggers face indexing.

- Page documentation: [google-photos.md](../../pages/google-photos.md)

## B. Complete Functionality

- **OAuth Account Management:**
  - Checks `KWIKPIC_GOOGLE_CLIENT_ID` and `KWIKPIC_GOOGLE_CLIENT_SECRET` (`google_picker.is_configured()`).
  - Starts OAuth with `redirect_uri = ${window.location.origin}/google-photos`, `access_type=offline`, `prompt=consent select_account`, and CSRF `state` token (`secrets.token_urlsafe(24)`).
  - Handles `?code=&state=` redirect parameters on mount, exchanges tokens, stores account JSON locally, and strips OAuth query params via `window.history.replaceState`.
  - Supports disconnecting accounts (`ConfirmDeleteModal`) without deleting already downloaded/indexed local photos.
- **Picker Session & Sync:**
  - Opens `pickerUri` in a new tab (`noopener,noreferrer`).
  - Clicking `Sync Selection` checks `session.mediaItemsSet`; returns `waiting_for_selection` if the user has not finished picking.
  - Downloads photos with `=d` full-resolution suffix via `ThreadPoolExecutor(max_workers=6)` into `<dest>/<safe_email>/YYYY/MM/`.
  - Tracks downloaded item IDs in `<safe_email>_synced.json` for incremental re-syncs.
  - Polls `GET /api/google/picker/status` every `1000ms` while running.
- **Takeout Archive Import:**
  - Accepts a folder path, a single `.zip`, or a folder containing `takeout-*.zip` files (extracted into a temporary directory cleaned up in `finally`).
  - Pre-hashes existing destination files with SHA-256 so re-imports are idempotent.
  - Merges sidecar JSON timestamps (`photoTakenTime`, fallback `creationTime`) and GPS (`geoDataExif`, fallback `geoData`) into JPEG EXIF tags (when missing) and sets file `mtime` via `os.utime`.
  - Polls `GET /api/google-takeout/status` every `1500ms` while running.
- **Auto-Indexing & Live Progress:** Both services trigger `indexer.start_scan(str(dest), source="google_photos")` on the FastAPI event loop after importing new files. `GooglePhotosSyncCard` listens on SSE `/api/index/events` (filtering `source === "google_photos"`) plus a `1000ms` `/api/stats` polling fallback while running.

## C. Business Logic & Key Formulas

- **Takeout Sidecar Lookup Order (`find_sidecar_json`):**
  1. `{name}.json`
  2. `{name}.supplemental-metadata.json`
  3. `{stem}.json`
  4. `{stem}.supplemental-metadata.json`
  5. If `stem.endswith("-edited")`: `{orig_stem}{suffix}.json` and `{orig_stem}{suffix}.supplemental-metadata.json`
  6. Truncated name fallback: if `len(name[:36]) >= 8`, match first `.json` file in `parent` starting with `name[:36]` (handles Google's ~46-char truncation).
- **Takeout EXIF Write Tags (`apply_metadata_to_file`, `.jpg`/`.jpeg` only, `quality=98`):**
  - Timestamp written to `0x9003` (`DateTimeOriginal`), `0x9004` (`DateTimeDigitized`), `0x0132` (`DateTime`) only if neither `0x9003` nor `0x0132` already exists.
  - GPS IFD `0x8825` written only if absent, converting decimal degrees to DMS rationals `((d, 1), (m, 1), (round(s*10000), 10000))`.
  - File `mtime`/`atime` updated unconditionally when `taken_ts` is present.
- **Token Expiry Buffer (`_get_valid_access_token`):** Refreshes access token via `grant_type=refresh_token` whenever `time.time() >= expires_at` where `expires_at = time.time() + expires_in - 60`.
- **Picker Filtering & Collision Handling:**
  - Skips items where `media_type != "PHOTO"`, `baseUrl` is missing, or `item_id in synced_ids`.
  - Reserves target filenames inside `path_lock` (`target_path.touch()`), appending `_{counter}` on collisions.
- **Safe Identifier Sanitization:** Account emails and labels keep only alphanumeric chars plus `@ . - _` (for account files) or `- _ .` (for destination subdirectories).
- **ZIP Extraction Guard:** For directory sources containing `takeout-*.zip`, extracts archives only if no loose supported image files exist under `src.rglob("*")`.

## D. End-to-End Execution Flow

```mermaid
sequenceDiagram
    participant U as User / Browser
    participant Card as GooglePhotosSyncCard
    participant API as FastAPI main.py
    participant GP as GooglePickerService
    participant TI as TakeoutImporter
    participant Idx as FolderIndexer

    alt Google Photos Picker Path
        U->>Card: Click Connect Google Account
        Card->>API: POST /api/google/auth/start
        API-->>Card: auth_url + CSRF state
        U->>API: Redirect back with ?code=&state= -> POST /api/google/auth/callback
        U->>Card: Pick Photos -> POST /api/google/picker/session
        U->>Card: Sync Selection -> POST /api/google/picker/sync
        API->>GP: ThreadPoolExecutor(6) download YYYY/MM/*
        GP->>Idx: start_scan(dest_root, source="google_photos")
    else Google Takeout Path
        U->>Card: Submit source_path, account_label, dest_dir
        Card->>API: POST /api/google-takeout/import
        API->>TI: Extract ZIP(s), SHA-256 dedupe, merge JSON EXIF
        TI->>Idx: start_scan(dest, source="google_photos")
    end
    Idx-->>Card: SSE /api/index/events (source="google_photos")
```

## E. Key Types & Interfaces

From [face-search.ts](../../../frontend/src/types/face-search.ts):

```typescript
export interface TakeoutImportStatus {
  status: "idle" | "running" | "completed" | "failed";
  account_label: string;
  source_path: string;
  dest_path: string;
  scanned_files: number;
  imported_files: number;
  skipped_duplicates: number;
  metadata_merged: number;
  error: string | null;
  started_at: string | null;
  finished_at: string | null;
}

export interface GoogleAccountItem {
  email: string;
  connected_at: string | null;
  synced_count: number;
}

export interface GoogleAccountsResponse {
  configured: boolean;
  default_dest_dir: string;
  accounts: GoogleAccountItem[];
}

export interface PickerSyncStatus {
  status: "idle" | "running" | "completed" | "failed" | "waiting_for_selection";
  email?: string;
  total_items?: number;
  downloaded: number;
  skipped: number;
  dest_path?: string;
  current_file?: string | null;
  error?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
}
```

From [components.ts](../../../frontend/src/types/components.ts):

```typescript
export interface GooglePhotosPageClientProps {
  initialStats?: LibraryStats | null;
  initialAccounts?: GoogleAccountsResponse | null;
}

export interface GooglePhotosSyncCardProps {
  initialAccounts?: GoogleAccountsResponse | null;
  onImportComplete?: () => void;
}
```

## F. Frontend & Backend Implementation

- **App Route:** `frontend/src/app/google-photos/page.tsx` (`dynamic = "force-dynamic"`, runs `Promise.all([getLibraryStats(), getGoogleAccountsData()])`).
- **Components:** `GooglePhotosPageClient.tsx`, `GooglePhotosSyncCard.tsx`, shared `ConfirmDeleteModal`, `Sidebar`, `PageTransition`.
- **Service & Cache:**
  - `frontend/src/lib/googlePhotosService.ts` — `getGoogleAccountsData` wrapped in `React.cache(...)` + `getGlobalCache("googleAccounts:data", 200)` + `googleAccounts:inFlight`, TTL `CACHE_TTLS.peopleMs` (1 hour).
  - `frontend/src/lib/api.ts` — `startTakeoutImport`, `fetchTakeoutStatus`, `fetchGoogleAccounts`, `startGoogleAuth`, `completeGoogleAuth`, `disconnectGoogleAccount`, `createGooglePickerSession`, `syncGooglePickerSession`, `fetchGooglePickerStatus`.
  - `syncGooglePickerSession` calls `invalidateCache(undefined, "all")`.
- **Backend Services:**
  - `backend/app/services/google_picker.py` (`GooglePickerService`, `PickerSyncStatus`) — stores credentials & synced IDs on disk in `<data_dir>/google_accounts/`.
  - `backend/app/services/takeout_importer.py` (`TakeoutImporter`, `TakeoutImportStatus`).
- **Backend Routes (`backend/app/main.py`):** `/api/google-takeout/import`, `/api/google-takeout/status`, `/api/google/accounts`, `/api/google/auth/start`, `/api/google/auth/callback`, `DELETE /api/google/accounts/{email}`, `/api/google/picker/session`, `/api/google/picker/sync`, `/api/google/picker/status`.

## G. Database Structure & Materialized Views

**Materialized Views:** `mvs: []` — KwikPic defines **no** PostgreSQL Materialized Views.

**Local File State (No OAuth DB Table):** Google OAuth tokens and synced Picker IDs live in JSON files under `<data_dir>/google_accounts/` (`<safe_email>.json` and `<safe_email>_synced.json`), not in PostgreSQL.

| Table | Role |
| --- | --- |
| `synced_folders` | Records imported `<dest>/<account>` folder once `indexer.start_scan` runs |
| `photos` / `faces` / `photo_embeddings` | Populated automatically by `FolderIndexer` after Picker download or Takeout import |

## H. Edge Cases, Guardrails & Verification

- **No Video Downloads:** Picker sync skips non-`"PHOTO"` items; Takeout importer skips files not in `settings.supported_extensions` (`.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`, `.heif`, `.dng`).
- **Single Concurrent Job Guards:** Starting a second Takeout import returns HTTP `409`; starting a second Picker sync returns HTTP `400`.
- **Pending OAuth State Is In-Memory:** `_pending_states` is cleared on backend restart; complete OAuth flow within the same server session.
- **Disconnect Keeps Local Files & Synced History:** `remove_account` deletes `<safe_email>.json` only; already imported files and `<safe_email>_synced.json` remain on disk.
- **HEIC/DNG Takeout Metadata:** EXIF tag injection runs only for `.jpg`/`.jpeg`; other formats receive `os.utime` timestamp updates only.
- **Takeout Favorite Flag Parsed Only:** `parse_takeout_metadata` extracts `favorited` and `description` from JSON sidecars, though `apply_metadata_to_file` only writes timestamp and GPS EXIF tags.
- **Verification:**
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && bun x knip
  cd backend && uv run pytest -v
  ```

## I. Source Code References

| File | Responsibility |
| --- | --- |
| `frontend/src/app/google-photos/page.tsx` | SSR entrypoint fetching stats and Google accounts in parallel |
| `frontend/src/components/GooglePhotosPageClient.tsx` | Page layout and stats refresh wrapper |
| `frontend/src/components/GooglePhotosSyncCard.tsx` | Dual-tab Picker/Takeout UI, OAuth callback handler, SSE + polling progress |
| `frontend/src/lib/googlePhotosService.ts` | `React.cache` + 1-hour global RAM cache for Google accounts |
| `frontend/src/lib/api.ts` | Google Picker & Takeout API wrappers |
| `backend/app/services/google_picker.py` | Multi-account OAuth, token refresh, Picker sessions, 6-worker download |
| `backend/app/services/takeout_importer.py` | Archive extraction, SHA-256 dedupe, JSON sidecar lookup & EXIF merge |
| `backend/app/main.py` | `/api/google-takeout/*` and `/api/google/*` route handlers |
| `backend/app/config.py` | `google_client_id`, `google_client_secret`, `google_photos_dir`, `supported_extensions` |
