# Page Doc: Photo Library & Sync (`/library`)

> **Parent Feature:** [Photo Library & Lightbox (`photo-library-and-lightbox`)](../features/photo-library-and-lightbox/README.md) · **Last Verified:** 2026-12-29

---

## 1. Route, Entrypoint & Implemented Features

| Property | Value |
| :--- | :--- |
| **URL Route** | `/library` |
| **Entrypoint File** | [frontend/src/app/library/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/library/page.tsx) |
| **Dynamic Mode** | `export const dynamic = "force-dynamic";` |
| **Loading Skeleton** | [frontend/src/app/library/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/library/loading.tsx) -> `<LibrarySkeleton />` (`PageSkeletons.tsx`) |
| **URL Search Params** | None |
| **Primary Client View** | [LibraryClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/LibraryClient.tsx) -> [FolderScanner.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/FolderScanner.tsx) + [DeleteFolderModal.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/DeleteFolderModal.tsx) |
| **SSR Fetch** | `await getLibraryStats().catch(() => null)` |

**Concrete Implemented Features:**
- **4 Library KPI Cards:** Indexed Photos, Indexed Faces, Synced Folders, Local Engine (`CoreML · RAW` / `JPG, PNG, WEBP, HEIC, DNG`).
- **Sync Local Folder Command Bar:** Input path sanitizer (strips surrounding quotes pasted from Finder/Explorer), configurable parallel worker count (`1..16`, default `5`), incremental Sync / Force Re-Sync / Cancel controls.
- **Debounced (`400 ms`) Interactive Folder Tree Preview** (`GET /api/folders/preview-tree`): inspects subfolders up to `max_depth = 10` / `max_nodes = 500`, shows image count, storage size, and `Empty` / `New` / `Synced` / `X/Y synced` status badges, cached in `treeCacheRef` per session.
- **Real-Time Progress Stream:** Subscribes to SSE `GET /api/index/events` (ignoring `source === "google_photos"`) plus `1000 ms` `/api/stats` polling fallback while scanning.
- **Synced Folders Bento Grid:** Filter/search input, internal vs external (`/Volumes/`) drive detection & connection badge (`is_connected`), inline rename (`PATCH /api/folders/{id}`), copy path, cross-platform **Reveal in Finder/Explorer** (`POST /api/folders/{id}/reveal`), and delete folder record (`<DeleteFolderModal />` -> `DELETE /api/folders/{id}`, keeping disk files untouched).
- **Smart Previews Backfill** (`POST /api/previews/generate`): generates missing `2048 px` WebP smart previews (`quality=85`) for offline viewing and ZIP fallback downloads.
- **Semantic Search Index (CLIP) Card:** Shows embedded/pending counts and Start/Cancel backfill buttons (`GET /api/search/semantic/status`, `POST /api/search/semantic/backfill`, `POST /api/search/semantic/cancel` — **NOT `/api/clip/*`**), polling every `1500 ms` while running.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
  subgraph DISK["Local / External Disk"]
    FS["Image files (.jpg/.jpeg/.png/.webp/.heic/.heif/.dng)"]
    THUMBS["data/thumbs/{id}.jpg (480px)"]
    PREV["data/previews/{id}.webp (2048px)"]
  end

  subgraph BE["FastAPI Backend"]
    IDX["FolderIndexer (N-parallel asyncio.to_thread)"]
    IMG["image_loader (sips on macOS DNG, EXIF, WebP/JPEG)"]
    FE["FaceEngine (InsightFace antelopev2)"]
    CLIP["ClipEngine (Xenova/clip-vit-base-patch32)"]
    DB["PostgreSQL (synced_folders, photos, faces, person_photo_matches, photo_embeddings)"]
    SSE["GET /api/index/events (SSE)"]
    STATS["GET /api/stats (3.0s stats_cache)"]
  end

  subgraph SSR["Next.js SSR (library/page.tsx)"]
    SVC["statsService.getLibraryStats()"]
  end

  subgraph UI["Client Components"]
    CLIENT["LibraryClient.tsx"]
    SCAN["FolderScanner.tsx"]
  end

  FS --> IMG --> FE --> DB
  IMG --> CLIP --> DB
  IMG --> THUMBS
  IMG --> PREV
  IDX --> SSE -->|"source !== 'google_photos'"| SCAN
  DB --> STATS --> SVC --> CLIENT --> SCAN
  SCAN -->|"preview-tree / index / previews / clip"| BE
```

---

## 3. Function-by-Function Deep Walkthroughs

### 3.1 `FolderIndexer._run_scan` (`backend/app/services/indexer.py`)
- **Source & Signature:** [backend/app/services/indexer.py:217](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/services/indexer.py#L217)
- **Step-by-Step Pipeline:**
  1. Upserts `synced_folders` row (`get_or_create_synced_folder`), setting `storage_type = "external"` if path starts with `"/Volumes/"` else `"internal"`.
  2. Discovers non-hidden files matching `settings.supported_extensions` in parallel with `db.get_all_photo_mtimes()`.
  3. **Incremental Skip Guard:** Unless `force=True`, skips a file only when `abs(existing_mtime - mtime) < 1e-6` **AND** both `{photo_id}.jpg` thumbnail and `{photo_id}.webp` smart preview exist on disk.
  4. Calls `self.engine.load()` once before spawning batches of `batch_size` (`1..16`, default `5`) via `asyncio.gather(asyncio.to_thread(_prepare_photo, ...))`.
  5. `_prepare_photo` decodes image (`sips` on macOS for `.dng`), preserves raw EXIF before RGB transpose, extracts all 4 EXIF categories, runs InsightFace `antelopev2`, and computes face `blur_score`, `yaw_ratio`, `eye_span_ratio`.
  6. Calls `db.batch_upsert_photo_faces`, precomputes matches against saved people (`_precompute_people_matches_for_photos`), optionally encodes CLIP image embeddings if `clip_engine.is_available_locally`, and writes JPEG thumbnail (`480 px`, `q=85`) + WebP smart preview (`2048 px`, `q=85`).
  7. **Stale File Pruning:** Deletes DB rows + thumb/preview files for indexed paths starting with `str(target) + os.sep` that are no longer present on disk.
  8. Updates `synced_folders.photo_count` and `face_count` and emits final SSE `completed` event.

### 3.2 `preview_folder_tree` (`backend/app/main.py`)
- **Source:** [backend/app/main.py:728](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L728) — `GET /api/folders/preview-tree?folder_path=...`
- Walks filesystem via `os.scandir` skipping dotfiles (`name.startswith(".")`) and symlinks (`follow_symlinks=False`), capped at `max_nodes = 500` and `max_depth = 10` (setting `truncated = True` if exceeded).
- Cross-references `db.get_synced_paths_under(target)` to compute `synced_direct`, `synced_total`, `pending_images`, and byte totals recursively.

### 3.3 Cross-Platform OS Reveal & DNG Decoding
- **`_reveal_on_os`** ([backend/app/main.py:1512](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L1512)):
  - `sys.platform == "darwin"`: `["open", "-R", str(target)]` (or `["open", str(target)]` for folders).
  - `sys.platform == "win32"`: `subprocess.Popen(["explorer", f"/select,{target}"])` (uses `Popen` because `explorer.exe` often exits with code `1` on success).
  - Linux/other: `["xdg-open", str(target.parent)]` (or folder directly).
- **`load_pil_image` DNG Decoding** ([backend/app/services/image_loader.py:349](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/services/image_loader.py#L349)): Gates `_decode_dng_with_sips` behind `is_dng and sys.platform == "darwin"`.
- **Frontend Path Split:** `getFolderDisplayName` in `FolderScanner.tsx` and `DeleteFolderModal.tsx` both split using `/[/\\]/`.

---

## 4. UI-to-Code Lineage Matrix

| Visible UI Element | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Indexed Photos / Faces KPIs | `LibraryClient` | `stats.photo_count`, `face_count` | `db.get_summary_counts` (`is_locked=FALSE`) | `GET /api/stats` |
| Synced Folders KPI | `LibraryClient` | `stats.synced_folders.length` | `db.get_synced_folders` | `synced_folders` |
| Folder tree preview rows | `FolderScanner` | `treePreview.tree` (`FolderTreeNode`) | `preview_folder_tree` | `GET /api/folders/preview-tree` |
| Scan progress bar | `FolderScanner` | `progress.processed / total` | `FolderIndexer._emit` | SSE `/api/index/events` + `/api/stats` |
| Folder online/offline badge | `FolderScanner` | `folder.is_connected`, `storage_type` | `Path(folder_path).exists()` | `GET /api/stats` |
| Generate Smart Previews button | `FolderScanner` | `stats.missing_previews` | `all_photo_ids` vs `data/previews/*.webp` | `GET /api/stats` -> `POST /api/previews/generate` |
| Semantic Search Index (CLIP) card | `FolderScanner` | `clipStatus.embedded_photos`, `pending_photos` | `db.get_clip_index_stats` | `GET /api/search/semantic/status` |
| Delete Folder modal counts | `DeleteFolderModal` | `folder.photo_count`, `face_count` | `db.delete_synced_folder` | `DELETE /api/folders/{id}` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** None.
- **SSR / Global Cache (`statsService.ts`):** Uses dynamic TTL via `getDynamicStatsTtlMs(scan.status === "running")`:
  - Scanning: `CACHE_TTLS.statsActiveMs = 3_000 ms` (3 s)
  - Idle: `CACHE_TTLS.statsIdleMs = 3_600_000 ms` (1 hour)
  - Stale-while-revalidate grace window: `CACHE_TTLS.staleGraceMs = 7_200_000 ms` (2 hours)
- **Backend RAM Cache (`main.py`):** `stats_cache_ttl = 3.0` seconds (bypassed when `fresh=true` or `scan_status == "running"`).
- **Session Tree Cache:** `FolderScanner.treeCacheRef` (`Map<string, FolderTreePreview>`) cleared whenever `stats.photo_count` changes.
- **Invalidation:** `startFolderScan` and `deleteSyncedFolder` call `invalidateCache(undefined, "all")`; `renameSyncedFolder` and `generateMissingPreviews` call `invalidateCache("stats", "stats")`.
- **PostgreSQL Materialized Views:** **None** (`mvs: []`).

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT call `/api/clip/*`:** CLIP backfill endpoints are **`/api/search/semantic/status`**, **`/api/search/semantic/backfill`**, and **`/api/search/semantic/cancel`**.
- **Do NOT invoke `sips` or `open -R` without `sys.platform == "darwin"`:** Always preserve Windows `explorer /select,<path>` (`Popen`) and Linux `xdg-open` branches.
- **Do NOT use `/` path splits in frontend display helpers:** Always split with `/[/\\]/`.
- **Do NOT forget `is_locked = FALSE` in `db.get_summary_counts`:** Summary KPIs must exclude locked photos and their faces.
- **Do NOT ignore `data.source === "google_photos"` filter on SSE events:** Keeps Google Photos sync progress isolated to `/google-photos`.
- **Do NOT remove files on disk in `DELETE /api/folders/{folder_id}`:** Only removes DB records and cleans up generated thumbnails in background.

---

## 7. Extension Playbook & Source References

1. To add a new image extension (e.g., `.avif`), add it to `settings.supported_extensions` in `backend/app/config.py`, verify decoding in `image_loader.py`, and add MIME type in `GET /api/images/{photo_id}`.
2. To expose Windows external drive detection alongside macOS `/Volumes/`, extend `db._detect_storage_type`.
3. Verify with `cd frontend && npm run lint && npx tsc --noEmit && bun x knip && npm run build` and `cd backend && uv run pytest -v`.

| File | Responsibility |
| :--- | :--- |
| [frontend/src/app/library/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/library/page.tsx) | SSR entrypoint fetching library stats |
| [frontend/src/app/library/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/library/loading.tsx) | Route loading boundary (`<LibrarySkeleton />`) |
| [frontend/src/components/LibraryClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/LibraryClient.tsx) | KPI cards and `<FolderScanner />` wrapper |
| [frontend/src/components/FolderScanner.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/FolderScanner.tsx) | Sync command bar, tree preview, SSE progress, folder grid, smart previews, CLIP backfill |
| [frontend/src/components/DeleteFolderModal.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/DeleteFolderModal.tsx) | Confirm dialog removing DB record only |
| [frontend/src/lib/statsService.ts](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/lib/statsService.ts) | Dynamic TTL (3s/1h) + SWR stats cache |
| [backend/app/services/indexer.py](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/services/indexer.py) | N-parallel folder scanner, preview backfill, SSE stream |
| [backend/app/services/image_loader.py](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/services/image_loader.py) | EXIF extraction, macOS `sips` DNG decode, JPEG/WebP writers |
| [backend/app/main.py:340-382](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L340-L382) | `GET /api/stats` with `stats_cache_ttl = 3.0` |
| [backend/app/main.py:699-868](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L699-L868) | `/api/previews/generate`, `/api/index*`, `/api/folders/*` |
| [backend/app/main.py:1512-1556](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L1512-L1556) | Cross-platform `_reveal_on_os` and reveal routes |
