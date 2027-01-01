# Page Doc: Album Detail (`/albums/[id]`)

> **Parent Feature:** [Albums & Smart Albums (`albums-and-smart-albums`)](../features/albums-and-smart-albums/README.md) · **Last Verified:** 2026-12-30

---

## 1. Route, Entrypoint & Implemented Features

| Property | Value |
| :--- | :--- |
| **URL Route** | `/albums/[id]` |
| **Entrypoint File** | [frontend/src/app/albums/[id]/(detail)/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/albums/[id]/(detail)/page.tsx) |
| **Dynamic Mode** | `export const dynamic = "force-dynamic";` |
| **Loading Skeleton** | [frontend/src/app/albums/[id]/(detail)/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/albums/[id]/(detail)/loading.tsx) -> `<AlbumDetailSkeleton />` (`PageSkeletons.tsx`) |
| **Route Param** | `id` (validated as positive integer; invalid IDs call `notFound()`) |
| **Primary Client View** | [AlbumDetailClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/AlbumDetailClient.tsx) |
| **SSR Parallel Fetch** | `Promise.all([getLibraryStats().catch(() => null), getAlbumDetail(albumId).catch(() => null)])` |

**Concrete Implemented Features:**
- Inline album title editing (`PATCH /api/albums/{id}`) via pencil toggle (`Enter` saves, `Escape` cancels).
- **Smart** badge + **Edit Rules** button opening `<SmartAlbumModal initialAlbum={album} />` for smart albums (`album.is_smart`).
- **Open in Studio** button linking directly to `/studio?album_id={album.id}` (when `photos.length > 0`).
- **Export Copies** (`ExportCopiesModal` -> `POST /api/photos/export/preview` & `POST /api/photos/export`) alongside **Download ZIP** in both the album header and `<SelectionDock />`.
- **Download ZIP** streaming archive (`GET /api/albums/{id}/download`) with offline smart-preview WebP -> JPEG (`quality=92`) fallback.
- **Delete Album** flow with `<ConfirmDeleteModal />` (`DELETE /api/albums/{id}` — preserves original library photos) redirecting to `/albums`.
- Multi-select grid (`<PhotoTimelineView groupByDate={false} selectable />` + `useRangeSelect` + `<SelectionDock deleteLabel="Remove" />`) supporting bulk favorite, bulk ZIP (`POST /api/photos/download-zip`), and removing selected photos from manual albums (`DELETE /api/albums/{id}/photos`).
- Lightbox (`<PhotoLightbox />`) with **Set as Cover** (`onSetAsCover` -> `PATCH /api/albums/{id}`) and **Delete Photo** callbacks updating local album state.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
  subgraph PG["PostgreSQL (kwikpic schema)"]
    ALB["albums (rules_json TEXT, is_smart)"]
    AP["album_photos"]
    PHOTOS["photos (is_locked = FALSE)"]
    SF["synced_folders"]
  end

  subgraph BE["FastAPI Backend (main.py + db.py)"]
    GET_ALB["GET /api/albums/{id} -> db.get_album()"]
    PATCH_ALB["PATCH /api/albums/{id}"]
    DEL_ALB["DELETE /api/albums/{id}"]
    REM_PH["DELETE /api/albums/{id}/photos"]
    ZIP_API["GET /api/albums/{id}/download"]
  end

  subgraph SSR["Next.js SSR (albums/[id]/(detail)/page.tsx)"]
    SVC_DET["albumsService.getAlbumDetail(albumId)"]
    SVC_ST["statsService.getLibraryStats()"]
  end

  subgraph UI["Client Components"]
    CLIENT["AlbumDetailClient.tsx"]
    GRID["PhotoTimelineView + SelectionDock + PhotoLightbox"]
    MODAL["SmartAlbumModal (Edit Rules)"]
  end

  ALB --> GET_ALB
  AP --> GET_ALB
  PHOTOS --> GET_ALB
  SF --> GET_ALB
  GET_ALB --> SVC_DET --> CLIENT
  SVC_ST --> CLIENT
  CLIENT --> GRID
  CLIENT -->|"Open in Studio"| STUDIO["/studio?album_id={id}"]
  CLIENT -->|"Download ZIP"| ZIP_API
  MODAL -->|"Save Rules"| PATCH_ALB --> ALB
  GRID -->|"Remove"| REM_PH --> AP
  CLIENT -->|"Delete Album"| DEL_ALB --> ALB
```

---

## 3. Function-by-Function Deep Walkthroughs

### 3.1 `db.get_album`
- **Source & Signature:** [backend/app/db.py:3890](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/db.py#L3890) — `get_album(self, album_id: int) -> dict | None`
- **Branching Logic:**
  - **Smart album (`is_smart == True`):** Builds SQL via `_build_smart_album_where(album_dict.get("rules"))`, queries `photos LEFT JOIN synced_folders` ordered by `COALESCE(p.taken_at, to_timestamp(p.mtime)) DESC, p.id DESC`, **`LIMIT 1000`**. Sets `photo_count = len(photo_rows)` and defaults `cover_photo_id` to first match if unset.
  - **Manual album (`is_smart == False`):** Joins `album_photos ap JOIN photos p ON p.id = ap.photo_id` with `ap.album_id = %s AND p.is_locked = FALSE`, ordered by `ap.sort_order ASC, ap.added_at DESC, p.id DESC`.
- **Return Object -> UI Display Mapping:** `{ album: AlbumSummary, photos: SearchMatch[] }` -> populates header, grid, lightbox, and smart edit modal.

### 3.2 `download_album_zip`
- **Source:** [backend/app/main.py:2658](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L2658) — `GET /api/albums/{album_id}/download`
- **Step-by-Step Logic:**
  1. Validates album exists (`404`) and has photos via `db.get_album_photo_paths(album_id)` (`404` if empty).
  2. Builds temporary ZIP with `compression=zipfile.ZIP_STORED` (fast, zero CPU waste on JPEG/HEIC/WebP).
  3. Deduplicates duplicate filenames with `_{count}` suffix via `_unique_arc_name`.
  4. If original file exists on disk, writes original bytes directly; else falls back to `resolved_preview_dir/{photo_id}.webp` re-encoded as JPEG (`quality=92`).
  5. Schedules temp-file cleanup via FastAPI `BackgroundTasks` and sanitizes filename: `re.sub(r"[^a-zA-Z0-9_-]+", "-", title).strip("-") or "album"`.

### 3.3 `db.add_photos_to_album` / `db.remove_photos_from_album`
- **Source:** [backend/app/db.py:4052-4126](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/db.py#L4052-L4126)
- Guarded at route level by `db.is_smart_album(album_id)` -> HTTP `400` (`"Cannot manually add/remove photos..."`).
- Removing the current `cover_photo_id` clears `albums.cover_photo_id = NULL` so the next `get_album` auto-promotes the first remaining unlocked photo.

---

## 4. UI-to-Code Lineage Matrix

| Visible UI Element | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Album title & inline input | `AlbumDetailClient` | `album.title` | `handleSaveTitle` -> `updateAlbum` | `PATCH /api/albums/{id}` |
| Smart pill & Edit Rules button | `AlbumDetailClient` | `album.is_smart` | `db._serialize_album` | `albums.is_smart` |
| Photo count subtitle | `AlbumDetailClient` | `photos.length` | `db.get_album` | `album_photos` or smart query (`LIMIT 1000`) |
| Open in Studio link | `AlbumDetailClient` | `album.id` | Next.js `<Link href="/studio?album_id=...">` | Navigates to `/studio` |
| Download ZIP button | `AlbumDetailClient` | `album.id` | `albumZipUrl(album.id)` | `GET /api/albums/{id}/download` |
| Photo grid | `PhotoTimelineView` | `photos[]` | `db.get_album` | `GET /api/albums/{id}` |
| SelectionDock Remove action | `SelectionDock` | `selectedIds` | `handleRemoveSelected` | `DELETE /api/albums/{id}/photos` |
| Lightbox Set as Cover | `PhotoLightbox` | `pid` | `updateAlbum(album.id, { cover_photo_id: pid })` | `PATCH /api/albums/{id}` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** Dynamic segment `[id]` parsed as `Number(id)`; non-integer or `<= 0` invokes Next.js `notFound()`.
- **Caches:**
  - Client `fetchAlbumDetail(albumId)` caches `"albums:detail:${albumId}"` using `CACHE_TTLS.albumsMs` (`3_600_000 ms` / 1 hour).
  - SSR `getAlbumDetail(albumId)` in `albumsService.ts` caches in `getGlobalCache<number, ...>("albums:detail")` with `CACHE_TTLS.statsIdleMs` (`3_600_000 ms` / 1 hour).
- **Invalidation:** Title edits, rule edits, cover updates, album deletion, and photo additions/removals call `invalidateCache("albums:", "albums")` (also clearing `studioService`).
- **PostgreSQL Materialized Views:** **None** (`mvs: []`).

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT allow manual photo removal on Smart Albums in backend:** Always enforce the `db.is_smart_album(album_id)` HTTP `400` guard.
- **Note live UI nuance on `SelectionDock` for Smart Albums:** `AlbumDetailClient` currently renders `SelectionDock` with `deleteLabel="Remove"` unconditionally; if user selects photos in a smart album and clicks Remove, the backend rejects it with HTTP `400` and displays the error banner.
- **Do NOT delete original files on disk when deleting an album:** `DELETE /api/albums/{id}` only removes rows from `albums` (cascading `album_photos`).
- **Do NOT omit `notFound()` check on non-numeric `[id]`:** Prevents `NaN` calls to `/api/albums/NaN`.
- **Do NOT forget smart-album `LIMIT 1000`:** Very large smart albums cap the detail grid at 1,000 newest photos, whereas `GET /api/albums/{id}/download` streams all matching photos without the 1,000 limit.

---

## 7. Extension Playbook & Source References

1. To guard the Remove button for smart albums in the UI, conditionally omit `onRequestDelete` (or hide `SelectionDock`'s Remove action) when `album.is_smart` is true.
2. To support drag-and-drop reordering in manual albums, add a `PATCH /api/albums/{id}/reorder` endpoint updating `album_photos.sort_order`.
3. Verify with `cd frontend && npm run lint && npx tsc --noEmit && bun x knip && npm run build` and `cd backend && uv run pytest -v`.

| File | Responsibility |
| :--- | :--- |
| [frontend/src/app/albums/[id]/(detail)/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/albums/[id]/(detail)/page.tsx) | SSR entrypoint validating `albumId` and loading stats + detail |
| [frontend/src/app/albums/[id]/(detail)/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/albums/[id]/(detail)/loading.tsx) | Route loading boundary (`<AlbumDetailSkeleton />`) |
| [frontend/src/components/AlbumDetailClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/AlbumDetailClient.tsx) | Header actions, inline rename, grid, SelectionDock, lightbox, modals |
| [frontend/src/lib/albumsService.ts](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/lib/albumsService.ts) | SSR `getAlbumDetail` cache service |
| [backend/app/db.py:3890-4157](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/db.py#L3890-L4157) | `get_album`, `update_album`, `delete_album`, photo membership, `get_album_photo_paths` |
| [backend/app/main.py:2600-2714](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L2600-L2714) | Album detail, update, delete, membership, and ZIP stream routes |
