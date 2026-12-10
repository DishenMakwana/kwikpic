# KwikPic Features — In-Depth Engineering Reference

## 1. Face Search & Reference Studio (`/`)
- **Inputs:** Drag/drop upload, browser camera (`CameraCaptureModal` via `getUserMedia`), or lightbox deep-link (`/?face_id=<id>`).
- **RAW/HEIC Handling:** `.dng` (via macOS `sips`) and `.heic`/`.heif` files convert to JPEG via `POST /api/preview` before previewing/searching; uploads `> 4 MB` are downscaled client-side.
- **`/?face_id=` Flow:** `ReferenceUploader` fetches `/api/faces/{face_id}/crop` for preview and stores `activeFaceId` (only setting `loadedFaceIdRef` after fetch completes to survive React StrictMode). Clicking **Find Matching Photos**, presets (`Balanced 0.40`, `Strict 0.55`), or **Save to People** passes `face_id` to `POST /api/search` / `POST /api/people` so the backend uses the stored 512-D embedding in Postgres instead of re-running face detection on a tight `320px` crop.
- **Hybrid Matching (`POST /api/search`):** Uses precomputed `person_photo_matches` if a selected face matches a saved person (`>= 0.70`), and vectorized NumPy (`matrix @ q`) for unsaved faces, supporting multi-face intersection (`All Faces`).

## 2. Lightbox & Apple-Style Face Strip (`PhotoLightbox.tsx`)
- **Viewer:** Cursor-centered zoom (`100%–400%`) & pan, keyboard arrows/`Esc`/`+`/`-`/`0`, EXIF camera/lens/exposure metadata, Google Maps GPS link, Copy Path, Download (HEIC/DNG -> JPEG), and **Open in Finder** (`POST /api/photos/{id}/reveal`).
- **Face Strip (`GET /api/photos/{id}/faces`):**
  - **Quality Gate:** Unregistered faces must pass `det_score >= 0.72`, `min(w, h) >= 64px`, `blur_score >= 4.0` (scale-normalized `160×160` Laplacian variance on inner 70% box), `yaw_ratio <= 0.40`, and `eye_span_ratio >= 0.24`. Matched saved people **always** appear.
  - **Lazy Evaluation:** Legacy indexed faces with `NULL` quality columns are evaluated once per image via `detect_pose_map` (single `det_model.detect` pass on full photo or `2048px` preview) and cached in `faces`.
  - **UI & Routing:** Renders 10 fixed-width (`w-11`) circular faces with `ring-1` white border and `snap-x` horizontal scroll; saved people sort first with name below. Clicking a saved person routes to `/people/{id}`; clicking an unregistered face routes to `/?face_id={face_id}`.
  - **Crop Cache:** `GET /api/faces/{id}/crop` generates a `320×320` JPEG once on disk (`face_crops/{id}.jpg`) with `Cache-Control: public, max-age=3600` (1h).

## 3. People, Groups & People Details (`/people`, `/people/[id]`)
- **Directory (`/people`):** Lists saved people and groups sorted by `is_pinned DESC, photo_count DESC`. Supports **New Group** (2+ members), pin/unpin, inline rename, and `ConfirmDeleteModal`.
- **Group Avatars (`save_group_avatar`):** Generates `320×320` grid thumbnails: `2×1` (2 members), `2×2` (3–4), `3×2` (5–6), `3×3` (7–9). Served with `Cache-Control: public, max-age=0, must-revalidate` and `?v=${person.updated_at}` cache-busting.
- **People Details (`/people/[id]`):**
  - Instant `loading.tsx` skeleton; SSR fetches `getLibraryStats()` + `getPersonTimelineData()` in parallel.
  - **SQL Pagination:** `get_person_timeline_page` paginates `photo_id`s in Postgres (`PAGE_SIZE = 100`, `LIMIT/OFFSET` + `COUNT(DISTINCT photo_id)`) with `IntersectionObserver` (`rootMargin: 600px`) infinite scroll.
  - **Folder Filter:** `get_person_folder_counts` returns only folders with `>= 1` matching photo for that person at the active threshold.
  - **2-Row Header:** Row 1 = identity + **Add Reference** (averages embeddings) + **Re-run Matching**; Row 2 = **Threshold** slider (left) + **All Folders** dropdown & **Face Boxes / Newest ↓** (right). URL query sync uses `window.history.replaceState` to avoid `force-dynamic` SSR re-renders.

## 4. Gallery, Favorites & Batch Actions (`/photos`, `/favorites`)
- **Views:** `SyncedPhotosView` (`200`/page infinite scroll) with `All / Internal / External` storage filter, searchable **All Folders** dropdown, `Newest ↓ / Oldest ↑` sort, and full-height (`flex-1`) empty states.
- **Timeline (`PhotoTimelineView`):** Memoizes justified row geometry (`laidOutMonths`), uses `loading="lazy"`, `decoding="async"`, and `[content-visibility:auto]` on month sections.
- **Batch Dock (`SelectionDock` + `usePhotoActions`):** Multi-select individual photos or date groups for bulk favorite, ZIP download (`POST /api/photos/bulk-download` / streaming), or bulk delete (`ConfirmDeleteModal`, safely skipping offline `/Volumes/...` files).

## 5. Local Folder Sync & Offline Previews (`/library`)
- **Folder Scanner (`FolderScanner.tsx`):** Live folder tree preview (`GET /api/folders/preview-tree`), `min-w-0 break-all` card titles, inline rename, Finder reveal, `DeleteFolderModal`, and **Generate Smart Previews**.
- **Indexer (`FolderIndexer`):** Parallel `N`-worker recursive scan with `1600×1600` + `2×2` tiled detection, stale-photo pruning, `2048px` WebP smart previews (used when external drives are unmounted), and SSE `/api/index/events` progress (ignores `source === "google_photos"`).

## 6. Google Photos Multi-Account Sync (`/google-photos`)
- **Google Picker API (Default Tab):** Multi-account OAuth (`photospicker.mediaitems.readonly` + `userinfo.email`, redirect `http://localhost:3002/google-photos`, `handledOAuthRef` StrictMode guard). Tokens and synced `mediaItem.id`s persist in `backend/data/google_accounts/`. Downloads originals (`=d`) in parallel (`ThreadPoolExecutor(6)`) into `/Users/dishen/Documents/personal/Photos/<email>/YYYY/MM/` and triggers indexing with `source="google_photos"`. Disconnecting uses `ConfirmDeleteModal`.
- **Google Takeout Importer:** Accepts `.zip` archives or extracted Takeout folders, matches `.json`/`.supplemental-metadata.json` sidecars, merges `photoTakenTime` + `geoData` into JPEG EXIF & `mtime`, deduplicates via SHA-256, and auto-indexes with `source="google_photos"`.
- **Isolated Live Progress:** `GooglePhotosSyncCard` shows real-time download progress + `/api/index/events` SSE face-indexing progress without polluting **Sync Local Folder** on `/library`.
