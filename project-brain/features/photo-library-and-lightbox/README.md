---
name: photo-library-and-lightbox
description: Core local photo ingestion pipeline, folder management, tree preview, smart preview generation, cross-platform EXIF/RAW loading, safe Trash deletion, global Sidebar/Toast shell, and full-bleed PhotoLightbox with URL sync, face strip, OCR drawer, zoom/pan, and EXIF inspector. Use when working on /library, indexer.py, image_loader.py, FolderScanner, PhotoLightbox, or /api/index*, /api/folders/*, /api/thumbnails, /api/images, /api/photos/* endpoints.
status: Verified
routes: ["/library"]
apis: ["GET /api/health", "GET /api/stats", "POST /api/index", "POST /api/index/cancel", "GET /api/index/events", "POST /api/previews/generate", "GET /api/folders/preview-tree", "PATCH /api/folders/{folder_id}", "DELETE /api/folders/{folder_id}", "POST /api/folders/{folder_id}/reveal", "GET /api/photos", "GET /api/photos/{photo_id}", "PATCH /api/photos/{photo_id}/favorite", "POST /api/photos/favorite", "POST /api/photos/download-zip", "POST /api/photos/export/preview", "POST /api/photos/export", "POST /api/photos/bulk-delete", "GET /api/photos/{photo_id}/faces", "POST /api/photos/{photo_id}/reveal", "GET /api/thumbnails/{photo_id}", "GET /api/images/{photo_id}", "GET /api/faces/{face_id}/crop", "POST /api/preview"]
tables: ["synced_folders", "photos", "faces", "person_photo_matches", "people", "person_members", "photo_embeddings", "photo_ocr"]
mvs: []
last_verified: "2026-12-29"
---

# Feature: Photo Library & Lightbox (`photo-library-and-lightbox`)

## Scope & Boundaries

- **Use when:**
  - Editing `/library`, `LibraryClient`, `FolderScanner`, `DeleteFolderModal`, `PhotoLightbox`, `ConfirmDeleteModal`, `ToastProvider`, `lightboxUrl.ts`, `toast.ts`, or `Sidebar.tsx`.
  - Modifying `backend/app/services/indexer.py`, `backend/app/services/image_loader.py`, or endpoints for health, stats, indexing, folder tree/CRUD/reveal, thumbnails, images, photo faces, bulk ZIP, or bulk delete.
- **Do NOT use when:**
  - Editing Google Photos OAuth/Takeout sync logic (see [google-photos-sync](../google-photos-sync/README.md)).
  - Editing CLIP search ranking or OCR backfill classification rules.

## A. Feature Overview & Page Docs

This foundational feature covers two pillars:
1. **Photo Library & Ingestion (`/library`):** Recursive N-parallel folder scanner with live folder tree preview, incremental `mtime` + asset caching, InsightFace + quality metrics extraction, optional local CLIP embedding, `480px` JPEG thumbnails, `2048px` WebP smart previews (for offline external drives), CLIP backfill controls, stale photo pruning, and cross-platform reveal/trash actions.
2. **Global Shell & PhotoLightbox:** Shared `Sidebar` (4 nav groups), `ToastProvider` (deduped 5s toasts + unhandled rejection trap), `ConfirmDeleteModal`, and the full-bleed `PhotoLightbox` used across Gallery, Search, People, Places, Memories, Albums, Explore, Best Shots, Culling, and Utilities.

- Page documentation: [library.md](../../pages/library.md)

## B. Complete Functionality

- **Library Dashboard (`/library` + `FolderScanner`):**
  - KPI strip: Indexed Photos, Indexed Faces, Synced Folders, Local Engine (`CoreML · RAW` — JPG, PNG, WEBP, HEIC, DNG).
  - Debounced (`400ms`) recursive **Folder Tree Preview** (`GET /api/folders/preview-tree`) showing image counts, sizes, and `Synced` / `New` / partial status per subfolder.
  - Configurable parallel workers (`concurrency` `1..16`, default `5`), incremental sync, force re-sync, cancel scan, smart preview backfill (`POST /api/previews/generate`), and CLIP semantic backfill status/start/cancel controls.
  - Live progress via SSE (`GET /api/index/events`) paired with a `1000ms` `/api/stats` polling fallback while running.
  - Synced folder management: filter, copy path, inline rename (`PATCH /api/folders/{id}`), reveal in OS file manager (`POST /api/folders/{id}/reveal`), and remove record (`DeleteFolderModal` -> `DELETE /api/folders/{id}` leaves disk files untouched).
- **Cross-Platform Media Serving & Actions:**
  - `GET /api/thumbnails/{id}` serves/lazily generates `480px` JPEG (`Cache-Control: public, max-age=86400`).
  - `GET /api/images/{id}` serves `2048px` WebP smart preview when `prefer_preview=true` (`X-KwikPic-Source: preview`), converts `.heic`/`.heif`/`.dng` to JPEG on the fly, and falls back to the offline WebP preview (re-encoded to JPEG `q=92` if `download=true`).
  - `POST /api/photos/download-zip` builds a `ZIP_STORED` archive, falling back to JPEG-encoded smart previews for offline external files (reported via `X-KwikPic-Offline-Previews` response header).
  - Lightbox **Export Copy** button opens `ExportCopiesModal` in `singleFileMode` (`POST /api/photos/export/preview` & `POST /api/photos/export` with `single_file_if_one: true`) alongside the existing **Download** link.
  - `POST /api/photos/bulk-delete` moves files to Trash via `send2trash`, safely skipping offline external drive files (`skipped_offline_count`).
- **Full-Bleed `PhotoLightbox`:**
  - URL sync via `?photo={id}` (`lightboxUrl.ts` using `history.replaceState`) supporting deep-linked standalone photos (`GET /api/photos/{id}`) and browser back/forward (`popstate`).
  - Instant two-layer rendering: cached `thumbnailUrl` base layer immediately replaced by decoded `previewImageUrl` (`prefer_preview=true`), plus neighbor preloading (`activeIndex ± 1`).
  - Zoom (`1×–4×`, step `0.25`) via buttons, `+`/`-`/`0`, double-click (`2×`), mouse wheel zoom-to-cursor, and trackpad pinch (`ctrlKey` wheel); drag-to-pan clamped to stage bounds; view-only `90°` clockwise rotation.
  - Bottom-left EXIF inspector (date, dimensions, size, camera, lens, exposure triangle, color space, software, clickable GPS link, WhatsApp badge).
  - Bottom-right Apple Photos-style **Faces Strip** (`GET /api/photos/{id}/faces`), sorted with named people first; clicking opens `/people/{person_id}` or `/?face_id={face_id}`.
  - Local OCR text drawer (`GET /api/photos/{id}/ocr`) with one-click copy.
  - Top bar actions: `Open in Finder`, `Copy Path`, `Copy Link`, `Text` (OCR), optional `Set Cover`, `Download`, and `Delete` (`ConfirmDeleteModal`).
- **Global Shell (`Sidebar`, `ToastProvider`):**
  - `Sidebar`: collapsible (`252px` -> `76px`), 4 nav groups (`Browse & Search`, `Curated & Collections`, `Create`, `Cleanup & Sources`). Highlights `/collage` for both `/collage` and `/studio`.
  - `ToastProvider`: max 5 visible toasts, auto-dismiss `5000ms`, dedupe window `1500ms` (`toast.ts`), global `unhandledrejection` listener.

## C. Business Logic & Key Formulas

- **Incremental Skip Condition (`FolderIndexer._run_scan`):**
  - Skip file only if `not force` AND `path in existing` AND `abs(existing_mtime - mtime) < 1e-6` AND both `thumbs/{photo_id}.jpg` and `previews/{photo_id}.webp` exist.
- **Per-Photo Pipeline (`_prepare_photo` + batch commit):**
  - `load_pil_image` -> `ImageOps.exif_transpose` (preserving `_kwikpic_raw_exif`, `_kwikpic_raw_orientation`, `_kwikpic_raw_info`) -> `RGB` conversion.
  - Extracts 4 EXIF categories: Camera & Lens, GPS (`_dms_to_decimal` rounded to 7 decimals; `S`/`W` negative), Timezone/Author/Software, Color & Image Properties (ICC profile description fallback to EXIF ColorSpace `1 -> sRGB`, `65535 -> Uncalibrated`).
  - InsightFace detection + `compute_face_blur_score` + `compute_pose_metrics` (`yaw_ratio`, `eye_span_ratio`).
  - Batch DB upsert -> `_precompute_people_matches_for_photos` -> optional `clip_engine.encode_image` (if `is_available_locally`) -> parallel save thumbnail (`480px` JPEG, `q=85`) + smart preview (`2048px` WebP, `q=85`, `method=4`).
  - After walk completes, deletes stale DB rows and cached thumb/preview files where `path.startswith(target + os.sep)` and `path not in seen_paths`.
- **Tree Preview Limits (`GET /api/folders/preview-tree`):** `max_nodes = 500`, `max_depth = 10`, skips dotfiles/dotdirs (`name.startswith(".")`).
- **Face Strip Quality Gate (`get_photo_faces_with_people` + lazy check):**
  - Named non-group matches (`similarity >= person.default_threshold`) always pass.
  - Unnamed faces must pass `det_score >= 0.72`, `min(bw, bh) >= 64px`, `blur_score >= 4.0`, `yaw_ratio <= 0.40`, `eye_span_ratio >= 0.24` (lazily evaluated and persisted if null). Sorted left-to-right by `bbox[0]`.
- **Cross-Platform OS & Storage Rules:**
  - `.dng` decode: `sips -s format jpeg -s formatOptions 92` gated on `sys.platform == "darwin"`.
  - File/folder reveal (`_reveal_on_os`): `open -R` / `open` on `darwin`; `explorer /select,<path>` / `explorer <path>` via `Popen` on `win32` (ignores explorer exit code 1); `xdg-open` on Linux.
  - Storage classification: `external` when `path.startswith("/Volumes/")`, else `internal`.
  - Safe Trash skip: `if storage_type == "external" and not src.exists(): skipped_offline += 1`.
- **Lightbox Zoom Math (`zoomToPoint`):**
  - `nextZoom = clamp(targetZoom, 1, 4)`
  - `s = nextZoom / prevZoom`, `rawX = mx - (mx - prevPan.x) * s`, clamped to `±max(0, (scaledW - stageW) / 2)`.
- **Dynamic Cache TTLs (`frontend/src/data/cache.ts`):**
  - `CACHE_TTLS.statsActiveMs = 3_000` (while `scan.status === "running"`).
  - `CACHE_TTLS.statsIdleMs = 3_600_000` (1 hour when idle).
  - `CACHE_TTLS.staleGraceMs = 7_200_000` (2 hours SWR grace in `statsService.ts`).
  - `CACHE_TTLS.memoriesMs = 600_000` (10 min).
  - Backend `stats_cache_ttl = 3.0s`.

## D. End-to-End Execution Flow

```mermaid
flowchart LR
    A["/library FolderScanner"] -->|"debounce 400ms"| B["GET /api/folders/preview-tree"]
    A -->|"POST /api/index"| C["FolderIndexer._run_scan\n(batch 1..16 parallel)"]
    C --> D["image_loader.load_pil_image\n+ extract_photo_metadata"]
    D --> E["FaceEngine + blur/pose\n+ optional CLIP encode"]
    E --> F["PostgreSQL batch_upsert\n+ precompute people matches"]
    F --> G["Save 480px JPG thumb\n+ 2048px WebP preview"]
    C -->|"SSE 15s keepalive"| H["GET /api/index/events"]
    G --> I["PhotoLightbox\n(?photo=id URL sync)"]
    I --> J["0ms thumb -> decoded WebP preview\n+ /faces strip + /ocr drawer"]
```

## E. Key Types & Interfaces

From [face-search.ts](../../../frontend/src/types/face-search.ts):

```typescript
export interface ScanProgress {
  status: "idle" | "running" | "completed" | "cancelled" | "error";
  folder_path: string | null;
  processed: number;
  total: number;
  indexed_new: number;
  skipped: number;
  faces_found: number;
  errors: number;
  current_file: string | null;
  message: string | null;
  source?: "local" | "google_photos";
}

export interface SyncedFolder {
  id: number;
  folder_path: string;
  display_name: string | null;
  photo_count: number;
  face_count: number;
  storage_type?: "internal" | "external";
  is_connected?: boolean;
  last_synced_at: string;
  created_at: string;
  updated_at?: string;
}

export interface LibraryStats {
  photo_count: number;
  face_count: number;
  missing_previews?: number;
  synced_folders: SyncedFolder[];
  scan: ScanProgress;
}

export interface PhotoFaceItem {
  face_id: number;
  photo_id: number;
  bbox: [number, number, number, number];
  det_score: number;
  person: { id: number; name: string; similarity: number } | null;
}
```

From [components.ts](../../../frontend/src/types/components.ts):

```typescript
export interface PhotoLightboxProps {
  matches: SearchMatch[];
  activeIndex: number | null;
  onSelectIndex: (index: number | null) => void;
  showSimilarity?: boolean;
  onSetAsCover?: (photoId: number) => Promise<void> | void;
  onDeletePhoto?: (photoId: number) => void;
}

export interface ConfirmDeleteModalProps {
  open: boolean;
  title: string;
  description: ReactNode;
  warning: ReactNode;
  confirmLabel?: string;
  isDeleting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}
```

## F. Frontend & Backend Implementation

- **App Route:** `frontend/src/app/library/page.tsx` (`dynamic = "force-dynamic"`, fetches `getLibraryStats()`).
- **Components:** `LibraryClient.tsx`, `FolderScanner.tsx`, `DeleteFolderModal.tsx`, `PhotoLightbox.tsx`, `ConfirmDeleteModal.tsx`, `ToastProvider.tsx`, `Sidebar.tsx`, `PageTransition.tsx`.
- **Libs & Caching:**
  - `frontend/src/lib/statsService.ts` — SWR cache (`React.cache` + `getGlobalCache("stats:data", 200)` + background refresh) using `getDynamicStatsTtlMs(isScanning)`.
  - `frontend/src/lib/lightboxUrl.ts` — `getPhotoIdFromUrl`, `setPhotoIdInUrl` (`?photo=` param).
  - `frontend/src/lib/toast.ts` — pub/sub toast bus with `1500ms` dedupe.
  - `frontend/src/app/api/cache/invalidate/route.ts` — clears global SSR caches by scope (`all`, `stats`, `photos`, `people`, `albums`, `memories`).
- **Backend Services:** `backend/app/services/indexer.py`, `backend/app/services/image_loader.py`.
- **Backend Endpoints (`backend/app/main.py`):** `/api/health`, `/api/stats`, `/api/index`, `/api/index/cancel`, `/api/index/events`, `/api/previews/generate`, `/api/folders/preview-tree`, `/api/folders/{id}`, `/api/folders/{id}/reveal`, `/api/photos*`, `/api/photos/{id}/faces`, `/api/photos/{id}/reveal`, `/api/faces/{id}/crop`, `/api/thumbnails/{id}`, `/api/images/{id}`, `/api/preview`.

## G. Database Structure & Materialized Views

**Materialized Views:** `mvs: []` — KwikPic defines **no** PostgreSQL Materialized Views. Acceleration relies on partial B-tree indexes, GIN FTS (`idx_photo_ocr_fts`), in-memory face/CLIP NumPy matrices (`Database._records_cache`, `_clip_matrix_cache`), and RAM TTL caches.

| Table | Key Columns & Indexes |
| --- | --- |
| `synced_folders` | `id PK`, `folder_path UNIQUE`, `display_name`, `storage_type`, `photo_count`, `face_count`, `last_synced_at`; `idx_synced_folders_last_synced` |
| `photos` | `id PK`, `folder_id FK`, `path UNIQUE`, `filename`, `width`, `height`, `mtime`, `taken_at`, `file_size`, `is_favorite`, `is_locked`, `storage_type`, `utility_category`, `overall_blur_score`, 4 EXIF categories; indexes: `idx_photos_path`, `idx_photos_folder_id`, `idx_photos_is_favorite` (partial), `idx_photos_storage_type`, `idx_photos_taken_at`, `idx_photos_is_locked` (partial), `idx_photos_utility_category` (partial). Dominant color columns **dropped**. |
| `faces` | `id PK`, `photo_id FK`, `bbox_json`, `det_score`, `embedding BYTEA`, `blur_score`, `yaw_ratio`, `eye_span_ratio`, `is_cluster_dismissed`; `idx_faces_photo_id` |
| `person_photo_matches` | PK `(person_id, face_id)`, `photo_id`, `similarity`, `bbox_json`; `idx_ppm_person_sim_photo`, `idx_ppm_photo_id`, `idx_ppm_face_id` |
| `people` / `person_members` | Saved people thresholds and group membership |
| `photo_embeddings` | `photo_id PK`, `model_name`, `embedding BYTEA` |
| `photo_ocr` | `photo_id PK`, `extracted_text`, `confidence`; GIN `idx_photo_ocr_fts` |

## H. Edge Cases, Guardrails & Verification

- **Locked Photos Hidden:** `get_summary_counts` and all list/search queries enforce `is_locked = FALSE`.
- **Single-Job Indexer:** `FolderIndexer.start_scan` and `start_preview_backfill` return current progress without spawning a duplicate job if `self.is_running`.
- **Offline External Drive Safety:** `bulk-delete` skips missing files on `storage_type == "external"` instead of deleting their index record; `download-zip` and `/api/images/{id}` fall back to `previews/{id}.webp`.
- **Folder Delete Cleanup:** `DELETE /api/folders/{id}` deletes DB rows and unlinks thumbnails via `BackgroundTasks` (does **not** touch original files on disk).
- **Cross-Platform Path Handling:** Frontend display helpers (`LibraryClient`, `FolderScanner`, `DeleteFolderModal`) split on `/[/\\]/`. Windows `.dng` decode is skipped (`sys.platform == "darwin"` gate on `sips`).
- **Toast Deduplication:** Rapid identical API failures within `1500ms` emit a single toast notification.
- **Verification:**
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && bun x knip
  cd backend && uv run pytest tests/test_api.py -v
  ```

## I. Source Code References

| File | Responsibility |
| --- | --- |
| `frontend/src/app/library/page.tsx` | SSR entrypoint for `/library` |
| `frontend/src/components/LibraryClient.tsx` | KPI cards and `FolderScanner` host |
| `frontend/src/components/FolderScanner.tsx` | Sync command bar, tree preview, worker controls, SSE/polling, CLIP backfill |
| `frontend/src/components/DeleteFolderModal.tsx` | Folder deletion confirmation wrapper |
| `frontend/src/components/PhotoLightbox.tsx` | Full-bleed viewer, dual-layer preview, zoom/pan, EXIF, face strip, OCR drawer |
| `frontend/src/components/ConfirmDeleteModal.tsx` | Shared animated destructive-action modal |
| `frontend/src/components/ToastProvider.tsx` | Global toast renderer + `unhandledrejection` listener |
| `frontend/src/components/Sidebar.tsx` | Collapsible 4-group navigation shell |
| `frontend/src/lib/lightboxUrl.ts` | `?photo=` URL parameter sync helpers |
| `frontend/src/lib/toast.ts` | Pub/sub toast dispatcher with 1500ms dedupe |
| `frontend/src/lib/statsService.ts` | Dynamic TTL SWR stats cache |
| `frontend/src/data/cache.ts` | `CACHE_TTLS` and `CACHE_LIMITS` constants |
| `backend/app/services/indexer.py` | `FolderIndexer`, parallel scanning, preview backfill, SSE stream |
| `backend/app/services/image_loader.py` | Pillow/HEIF/`sips` decoding, 4-category EXIF extraction, thumbs/previews/avatars |
| `backend/app/main.py` | Health, stats, index, folder, thumbnail, image, ZIP, delete, reveal endpoints |
| `backend/app/db.py` | Schema migrations, indexes, `is_locked` filtering, face strip & photo CRUD |
| `backend/tests/test_api.py` | End-to-end API, indexing, reveal, ZIP, and deletion tests |
