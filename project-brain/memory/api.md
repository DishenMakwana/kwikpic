# Backend API Reference (`backend/app/main.py`)

All endpoints are served by FastAPI (`127.0.0.1:8000`) and proxied by Next.js via `/api/*`.

---

## 1. Health, Stats & Indexing

- **`GET /api/health`**
  - **Purpose:** Verify backend readiness, InsightFace model (`antelopev2`), and active ONNX Runtime providers (`CoreMLExecutionProvider` / `CPUExecutionProvider`).
- **`GET /api/stats`**
  - **Params:** Query `fresh: bool = False`.
  - **How it works:** Returns `photo_count`, `face_count`, `missing_previews`, `synced_folders`, and `scan` (`indexer.progress`). Uses a 3s in-memory TTL cache unless `fresh=True` or `scan.status == "running"`.
- **`POST /api/index`**
  - **Params:** JSON `{ folder_path: str, force: bool = False, concurrency: int = 5 (1–16) }`.
  - **How it works:** Invalidates stats cache and starts `FolderIndexer.start_scan(...)` in an async task (`source="local"`), running 1600×1600 + 2×2 tiled face detection, thumbnail/preview generation, and incremental DB upserts.
- **`POST /api/index/cancel`**
  - **How it works:** Sets `indexer._cancel_event` to stop an active scan cleanly.
- **`GET /api/index/events`**
  - **How it works:** Server-Sent Events (`text/event-stream`) streaming live `ScanProgress` payloads (`source: "local" | "google_photos"`).
- **`POST /api/previews/generate`**
  - **Params:** Optional JSON `{ folder_id?: int, concurrency: int = 5 }`.
  - **How it works:** Backfills `2048px` WebP smart previews for already-indexed photos missing `previews/{id}.webp`.

---

## 2. Folders

- **`GET /api/folders/preview-tree`**
  - **Params:** Query `folder_path: str`.
  - **How it works:** Recursively inspects directory hierarchy (capped at 500 subfolders) and compares against `photos` in Postgres to report `synced_images`, `pending_images`, and `storage_type` (`internal` vs `external`).
- **`PATCH /api/folders/{folder_id}`**
  - **Params:** Path `folder_id: int`, JSON `{ display_name: str }`.
  - **How it works:** Updates `synced_folders.display_name` in Postgres.
- **`DELETE /api/folders/{folder_id}`**
  - **Params:** Path `folder_id: int`.
  - **How it works:** Deletes the `synced_folders` row (cascading `photos`, `faces`, `person_photo_matches`) and queues background cleanup of cached thumbnails/previews.
- **`POST /api/folders/{folder_id}/reveal`**
  - **Params:** Path `folder_id: int`.
  - **How it works:** Opens the folder in macOS Finder (`open` subprocess).

---

## 3. Face Search & Preview

- **`POST /api/search`**
  - **Params:** Multipart Form `file?: UploadFile`, `face_id?: int`, `threshold: float = 0.55`, `face_index: int = 0`, `face_indices?: str` (comma-separated).
  - **How it works:**
    - If `face_id` is passed: looks up the pre-indexed 512-D embedding directly from `db.load_all_face_records()` (avoids detector failure on tight `320px` crops).
    - If `file` is passed: decodes image (with SHA-256 LRU `ref_cache` of size 16) and runs `face_engine.extract_faces`.
    - Matches selected face(s): uses `db.get_person_timeline` / `get_person_face_hits` when a face matches a saved person (`>= 0.70`), and vectorized NumPy (`matrix @ q`) for unsaved faces, supporting multi-face intersection (`All Faces`).
- **`POST /api/preview`**
  - **Params:** Multipart `file: UploadFile`.
  - **How it works:** Converts `.dng` (via macOS `sips`) or `.heic`/`.heif` uploads into browser-viewable JPEG bytes.

---

## 4. Photos, Batch Actions & Media Serving

- **`GET /api/photos`**
  - **Params:** Query `limit (1–1000, default 100)`, `offset (>=0)`, `order ("asc"|"desc")`, `folder_id?: int`, `favorites_only: bool = False`, `storage_type?: "internal"|"external"`.
  - **How it works:** Queries `photos` joined with `synced_folders` using SQL `LIMIT/OFFSET` and returns `{ photos, total, limit, offset, has_more }`.
- **`PATCH /api/photos/{photo_id}/favorite`**
  - **Params:** Path `photo_id: int`, JSON `{ is_favorite: bool }`. Updates `photos.is_favorite`.
- **`POST /api/photos/favorite`**
  - **Params:** JSON `{ photo_ids: list[int], is_favorite: bool }`. Bulk updates `photos.is_favorite`.
- **`POST /api/photos/download-zip`**
  - **Params:** JSON `{ photo_ids: list[int] }`. Streams a temporary `.zip` of original files (skips missing offline files) and deletes temp file in `BackgroundTasks`.
- **`POST /api/photos/bulk-delete`**
  - **Params:** JSON `{ photo_ids: list[int] }`. Deletes local files on disk (skipping offline `/Volumes/...` paths) and removes DB rows + cached thumbnails/previews.
- **`GET /api/photos/{photo_id}/faces`**
  - **Params:** Path `photo_id: int`.
  - **How it works:** Queries `db.get_photo_faces_with_people` (joins `faces` + `person_photo_matches` + `people`). Always keeps matched saved people; filters unregistered faces by `det_score >= 0.72`, `size >= 64px`, `blur_score >= 4.0`, `yaw_ratio <= 0.40`, `eye_span_ratio >= 0.24`. If legacy faces have `NULL` quality columns, runs `detect_pose_map` + `compute_face_blur_score` once on the photo (or `2048px` preview fallback) and caches results in `faces`.
- **`GET /api/faces/{face_id}/crop`**
  - **Params:** Path `face_id: int`.
  - **How it works:** Serves cached `face_crops/{face_id}.jpg` (`Cache-Control: public, max-age=3600`); generates lazily (`320×320`) from original or `previews/{photo_id}.webp` fallback if missing.
- **`GET /api/thumbnails/{photo_id}`**
  - **How it works:** Serves `thumbs/{photo_id}.jpg` (`480px`, `max-age=86400`), generating lazily if missing.
- **`GET /api/images/{photo_id}`**
  - **Params:** Path `photo_id: int`, Query `prefer_preview: bool = False`.
  - **How it works:** Serves `2048px` WebP smart preview when `prefer_preview=True` or original is offline; otherwise serves full-res image (converting HEIC/DNG to JPEG on the fly).
- **`POST /api/photos/{photo_id}/reveal`**
  - **How it works:** Reveals file in macOS Finder (`open -R <path>`).

---

## 5. People & Groups

- **`GET /api/people`**
  - **Params:** Query `threshold?: float`. Lists saved people & groups sorted by `is_pinned DESC, photo_count DESC`.
- **`POST /api/people`**
  - **Params:** Multipart Form `file?: UploadFile`, `face_id?: int`, `name: str`, `face_index: int = 0`, `threshold: float = 0.55`.
  - **How it works:** Extracts embedding (from `face_id` DB record or `file` upload), inserts `people` row, saves `people/{id}.jpg` avatar, and precomputes `person_photo_matches` across all indexed faces.
- **`POST /api/people/group`**
  - **Params:** JSON `{ name: str, member_ids: list[int] }`. Creates a group person in `people` + `person_members` and generates a `2×1`/`2×2`/`3×2`/`3×3` grid avatar (`save_group_avatar`).
- **`GET /api/people/{person_id}`**
  - **Params:** Path `person_id: int`, Query `threshold?: float`, `order: "asc"|"desc"`, `limit (1–1000, default 100)`, `offset (>=0)`, `folder_id?: int`.
  - **How it works:** Runs `db.get_person`, `db.get_person_timeline_page` (SQL-paginated `photo_id`s), and `db.get_person_folder_counts` (folders with `>= 1` match at `effective_threshold`) in parallel.
- **`POST /api/people/{person_id}/recompute`**
  - **Params:** Path `person_id: int`, Query `threshold?: float`, `order: "asc"|"desc"`. Updates `default_threshold`, clears and recomputes `person_photo_matches`, returns fresh timeline.
- **`POST /api/people/{person_id}/references`**
  - **Params:** Path `person_id: int`, Multipart `file: UploadFile`, `face_index: int = 0`, `threshold?: float`. Adds reference embedding to `person_references`, averages all reference embeddings, and recomputes matches.
- **`PATCH /api/people/{person_id}`** & **`DELETE /api/people/{person_id}`**
  - **Params:** `PATCH` JSON `{ name?, is_pinned?, default_threshold? }`. Updates or deletes person + avatar file.
- **`GET /api/people/{person_id}/avatar`**
  - **How it works:** Serves `people/{person_id}.jpg` with `Cache-Control: public, max-age=0, must-revalidate`.

---

## 6. Google Photos Multi-Account Sync

- **`POST /api/google-takeout/import`** & **`GET /api/google-takeout/status`**
  - **Params (`POST`):** JSON `{ source_path: str, dest_dir?: str, account_label: str = "google_photos" }`.
  - **How it works:** Extracts `.zip`/folder in background, merges `.json`/`.supplemental-metadata.json` timestamps & GPS into EXIF/mtime, deduplicates via SHA-256, saves to `<dest>/<label>/YYYY/MM/`, and triggers `indexer.start_scan(..., source="google_photos")`.
- **`GET /api/google/accounts`**
  - **How it works:** Returns `{ configured, default_dest_dir, accounts }` from `backend/data/google_accounts/*.json`.
- **`POST /api/google/auth/start`** & **`POST /api/google/auth/callback`**
  - **Params:** `start` JSON `{ redirect_uri }`; `callback` JSON `{ code, state, redirect_uri }`.
  - **How it works:** Runs Google OAuth (`photospicker.mediaitems.readonly` + `userinfo.email`), validates `state`, and saves tokens to `google_accounts/<email>.json`.
- **`DELETE /api/google/accounts/{email}`**
  - **How it works:** Removes `google_accounts/<email>.json`.
- **`POST /api/google/picker/session`**
  - **Params:** JSON `{ email }`. Creates a Google Photos Picker session and returns `{ session_id, picker_uri, expire_time }`.
- **`POST /api/google/picker/sync`** & **`GET /api/google/picker/status`**
  - **Params (`POST`):** JSON `{ email, session_id, dest_dir?: str }`.
  - **How it works:** Checks `mediaItemsSet`; if ready, starts a background `ThreadPoolExecutor(6)` download of `=d` originals (skipping IDs in `<email>_synced.json`) and triggers `indexer.start_scan(..., source="google_photos")`.
