---
name: albums-and-smart-albums
description: Manual photo albums and rule-based dynamic Smart Albums with live rule preview, cover management, ZIP export, and Studio integration. Use when working on /albums, /albums/[id], SmartAlbumModal, AddToAlbumModal, or album_photos / rules_json logic.
status: Verified
routes: ["/albums", "/albums/[id]"]
apis: ["GET /api/albums", "POST /api/albums/smart-preview", "POST /api/albums", "GET /api/albums/{album_id}", "PATCH /api/albums/{album_id}", "DELETE /api/albums/{album_id}", "POST /api/albums/{album_id}/photos", "DELETE /api/albums/{album_id}/photos", "GET /api/albums/{album_id}/download"]
tables: ["albums", "album_photos", "photos", "person_photo_matches", "synced_folders"]
mvs: []
last_verified: "2026-12-30"
---

# Feature: Albums & Smart Albums (`albums-and-smart-albums`)

## Scope & Boundaries

- **Use when:**
  - Editing `/albums`, `/albums/[id]`, `AlbumsClient`, `AlbumDetailClient`, `SmartAlbumModal`, `AddToAlbumModal`, or `albumsService`.
  - Modifying `albums` / `album_photos` schema, `rules_json` parsing, `POST /api/albums/smart-preview`, or `GET /api/albums/{album_id}/download`.
- **Do NOT use when:**
  - Editing automated daily stories (see [memories](../memories/README.md)).
  - Editing Studio rendering after launching `/studio?album_id=` (see [collage-studio](../collage-studio/README.md) and [slideshow-studio](../slideshow-studio/README.md)).

## A. Feature Overview & Page Docs

KwikPic supports two album types stored in the `albums` table: **Manual Albums** (explicit rows in `album_photos` with `sort_order`) and **Smart Albums** (`is_smart = TRUE`, dynamic SQL predicate serialized in `albums.rules_json TEXT`). Smart Albums evaluate live against unlocked photos whenever listed, opened, or downloaded, and provide a live match counter + 4-thumbnail preview strip inside `SmartAlbumModal`.

- Page documentation:
  - [albums.md](../../pages/albums.md)
  - [album-detail.md](../../pages/album-detail.md)

## B. Complete Functionality

- **Albums Directory (`/albums`):**
  - Lists all Manual and Smart Albums ordered by `updated_at DESC, id DESC`, showing a `Smart` badge on dynamic albums.
  - `New Album` modal creates a manual album (`title` max 120 chars, optional `description` max 500 chars).
  - `New Smart Album` opens `SmartAlbumModal` to configure `match` (`all` / `any`), folders, people, camera models (top 10 from `fetchLibraryInsights`, excluding `"Unknown / No EXIF"`), date range, minimum file size (MB), and favorites-only toggle.
  - `Refresh` refetches both stats and albums.
- **Album Detail (`/albums/[id]`):**
  - Inline title editing (`PATCH /api/albums/{id}`), album deletion (`ConfirmDeleteModal` leaves original photos intact), `Edit Rules` button (Smart Albums only), `Open in Studio` link (`/studio?album_id={id}`), `Export Copies` (`ExportCopiesModal`), and `Download ZIP` (`GET /api/albums/{id}/download`).
  - Photo grid via `PhotoTimelineView` (`groupByDate={false}`, favorite toggles, range selection via `useRangeSelect`), `SelectionDock` (select all, bulk favorite, bulk ZIP, `Export Copies`, `Remove` from album), and `PhotoLightbox` with `onSetAsCover` and `onDeletePhoto`.
- **Add to Album Modal (`AddToAlbumModal`):**
  - Shared modal triggered from selection docks across the app. Filters out Smart Albums (`!a.is_smart`), allowing users to add selected IDs to an existing manual album or create a new one inline.

## C. Business Logic & Key Formulas

- **Smart Album SQL Builder (`Database._build_smart_album_where`):**
  - Supported rule clauses (joined by `OR` when `rules.match.lower() == "any"`, otherwise `AND`):
    - `folder_ids`: `p.folder_id = ANY(%s)` (positive integers only)
    - `person_ids`: `EXISTS (SELECT 1 FROM person_photo_matches ppm WHERE ppm.photo_id = p.id AND ppm.person_id = ANY(%s))`
    - `camera_models`: `COALESCE(TRIM(p.camera_model), '') = ANY(%s)`
    - `favorites_only`: `p.is_favorite = TRUE`
    - `date_from`: `COALESCE(p.taken_at, to_timestamp(p.mtime)) >= %s::TIMESTAMPTZ`
    - `date_to`: if length is `10` (`YYYY-MM-DD`), appends `T23:59:59Z`; checks `<= %s::TIMESTAMPTZ`
    - `min_size_mb`: `p.file_size >= int(float(min_size_mb) * 1024 * 1024)`
    - `min_megapixels`: `(p.width::BIGINT * p.height::BIGINT) >= int(float(min_mp) * 1_000_000)`
  - Always wrapped with `p.is_locked = FALSE` (when no clauses are present, returns `p.is_locked = FALSE` matching the entire unlocked library).
- **Cover Photo Resolution Precedence:**
  1. Explicit `albums.cover_photo_id` if non-null and referenced photo has `is_locked = FALSE`.
  2. First unlocked photo in `album_photos` ordered by `sort_order ASC, added_at DESC`.
  3. For Smart Albums with no cover yet: first matching photo ID (`ORDER BY COALESCE(taken_at, to_timestamp(mtime)) DESC, id DESC`).
- **Live Preview Debounce & Sample Size:** `SmartAlbumModal` debounces `POST /api/albums/smart-preview` by `250ms`; backend returns `total` count and `sample_photo_ids` (`LIMIT 4`).
- **Manual Mutation Guard:** `POST /api/albums/{id}/photos` and `DELETE /api/albums/{id}/photos` return HTTP `400` if `db.is_smart_album(album_id)` is `True`.
- **Smart Album Detail Cap:** `Database.get_album` fetches up to `LIMIT 1000` photos for a Smart Album; `get_album_photo_paths` (used for ZIP export) returns **all** matching photos with no 1,000-row cap.
- **ZIP Export Fallback (`GET /api/albums/{id}/download`):**
  - Uses `zipfile.ZIP_STORED` into a temp file deleted via `BackgroundTasks`.
  - Deduplicates colliding filenames as `{stem}_{n}{suffix}`.
  - When original file is offline/missing on disk, falls back to `previews/{photo_id}.webp` re-encoded as JPEG (`quality=92`) named `{stem}.jpg`.
  - Download filename sanitized via `re.sub(r"[^a-zA-Z0-9_-]+", "-", title).strip("-") or "album"`.

## D. End-to-End Execution Flow

```mermaid
sequenceDiagram
    participant U as User / Browser
    participant UI as AlbumsClient / SmartAlbumModal
    participant API as FastAPI main.py
    participant DB as Database (db.py)

    U->>UI: Toggle Smart Album rules (folder/person/camera/date/size)
    UI->>UI: Debounce 250ms
    UI->>API: POST /api/albums/smart-preview (SmartAlbumRules)
    API->>DB: preview_smart_album(rules) -> _build_smart_album_where
    DB-->>API: { total, sample_photo_ids (max 4) }
    API-->>UI: Update count & 4-photo preview strip
    U->>UI: Click Create Smart Album
    UI->>API: POST /api/albums (is_smart=true, rules=...)
    API->>DB: INSERT INTO albums (rules_json TEXT)
    DB-->>API: AlbumSummary
    API-->>UI: invalidateCache("albums:", "albums") -> append album
```

## E. Key Types & Interfaces

From [face-search.ts](../../../frontend/src/types/face-search.ts):

```typescript
export interface SmartAlbumRules {
  match: "all" | "any";
  folder_ids?: number[];
  person_ids?: number[];
  camera_models?: string[];
  favorites_only?: boolean;
  date_from?: string | null;
  date_to?: string | null;
  min_size_mb?: number | null;
  min_megapixels?: number | null;
}

export interface SmartAlbumPreviewResponse {
  total: number;
  sample_photo_ids: number[];
}

export interface AlbumSummary {
  id: number;
  title: string;
  description: string;
  cover_photo_id: number | null;
  photo_count: number;
  is_smart?: boolean;
  rules?: SmartAlbumRules | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface AlbumsResponse {
  albums: AlbumSummary[];
}

export interface AlbumDetailResponse {
  album: AlbumSummary;
  photos: SearchMatch[];
}
```

From [components.ts](../../../frontend/src/types/components.ts):

```typescript
export interface AlbumsClientProps {
  initialStats?: LibraryStats | null;
  initialAlbums?: AlbumSummary[] | null;
}

export interface AlbumDetailClientProps {
  albumId: number;
  initialStats?: LibraryStats | null;
  initialDetail?: AlbumDetailResponse | null;
}

export interface AddToAlbumModalProps {
  open: boolean;
  photoIds: number[];
  onClose: () => void;
  onAdded?: (albumTitle: string, addedCount: number) => void;
}

export interface SmartAlbumModalProps {
  open: boolean;
  initialAlbum?: AlbumSummary | null;
  folders: SyncedFolder[];
  onClose: () => void;
  onSaved: (album: AlbumSummary, isEdit: boolean) => void;
  initialRules?: SmartAlbumRules | null;
}
```

## F. Frontend & Backend Implementation

- **App Routes:**
  - `frontend/src/app/albums/(list)/page.tsx` — `Promise.all([getLibraryStats(), getAlbumsList()])`.
  - `frontend/src/app/albums/[id]/(detail)/page.tsx` — validates positive integer `id` (`notFound()` otherwise), runs `Promise.all([getLibraryStats(), getAlbumDetail(albumId)])`.
- **Components:** `AlbumsClient.tsx`, `AlbumDetailClient.tsx`, `SmartAlbumModal.tsx`, `AddToAlbumModal.tsx`.
- **Caches:**
  - Client cache (`frontend/src/lib/api.ts`): `CACHE_TTLS.albumsMs` (`3_600_000` ms = 1 hour) for `"albums:list"` and `"albums:detail:{id}"`.
  - SSR cache (`frontend/src/lib/albumsService.ts`): `getAlbumsList` and `getAlbumDetail` wrapped in `React.cache(...)` + `getGlobalCache` (`"albums:list"`, `"albums:detail"`, plus in-flight maps), TTL `CACHE_TTLS.statsIdleMs` (1 hour).
  - Invalidated on `"all"`, `"photos"`, and `"albums"` scopes (also clears `studioService` cache).
- **Backend Endpoints (`backend/app/main.py`):**
  - `GET /api/albums`, `POST /api/albums/smart-preview`, `POST /api/albums`
  - `GET /api/albums/{album_id}`, `PATCH /api/albums/{album_id}`, `DELETE /api/albums/{album_id}`
  - `POST /api/albums/{album_id}/photos`, `DELETE /api/albums/{album_id}/photos`
  - `GET /api/albums/{album_id}/download`

## G. Database Structure & Materialized Views

**Materialized Views:** `mvs: []` — KwikPic defines **no** PostgreSQL Materialized Views. Smart Album membership is computed dynamically via `_build_smart_album_where` against live `photos` rows; `albums.rules_json` is stored as plain `TEXT` containing serialized JSON.

| Table | Columns | Constraints & Indexes |
| --- | --- | --- |
| `albums` | `id SERIAL PK`, `title TEXT NOT NULL`, `description TEXT NOT NULL DEFAULT ''`, `cover_photo_id BIGINT FK -> photos(id) ON DELETE SET NULL`, `is_smart BOOLEAN NOT NULL DEFAULT FALSE`, `rules_json TEXT DEFAULT NULL`, `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ` | `rules_json` is JSON-encoded `TEXT` |
| `album_photos` | `album_id INTEGER FK -> albums(id) ON DELETE CASCADE`, `photo_id BIGINT FK -> photos(id) ON DELETE CASCADE`, `sort_order INTEGER NOT NULL DEFAULT 0`, `added_at TIMESTAMPTZ` | PK `(album_id, photo_id)`, `idx_album_photos_album_sort (album_id, sort_order, added_at DESC)` |

## H. Edge Cases, Guardrails & Verification

- **Exact Endpoint & Storage Format:** Smart Album live preview endpoint is `POST /api/albums/smart-preview`. Rules are persisted in `albums.rules_json` as serialized `TEXT`.
- **Smart Album Person Filter Note:** `_build_smart_album_where` checks `EXISTS (SELECT 1 FROM person_photo_matches ppm WHERE ppm.photo_id = p.id AND ppm.person_id = ANY(%s))` without joining `people.default_threshold` — it relies on precomputed match rows already stored in `person_photo_matches`.
- **Smart Album Edit Guard:** `update_album` only updates `rules_json` when `existing.get("is_smart")` is truthy; manual albums cannot be converted into Smart Albums via `PATCH`.
- **Locked Photos Excluded:** `list_albums`, `get_album`, `preview_smart_album`, `create_album`, `add_photos_to_album`, and `get_album_photo_paths` all filter `p.is_locked = FALSE`.
- **Cross-Platform Folder Labels:** `SmartAlbumModal` splits folder paths with `/[/\\]/`.
- **UI Gap Note:** `SmartAlbumRules` supports `min_megapixels` on the backend and TypeScript type, though `SmartAlbumModal` does not currently render a `min_megapixels` input control.
- **Verification:**
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && bun x knip
  cd backend && uv run pytest tests/test_albums_and_locked.py tests/test_smart_albums.py -v
  ```

## I. Source Code References

| File | Responsibility |
| --- | --- |
| `frontend/src/app/albums/(list)/page.tsx` | SSR album list route |
| `frontend/src/app/albums/[id]/(detail)/page.tsx` | SSR album detail route with ID validation |
| `frontend/src/components/AlbumsClient.tsx` | Directory grid, manual album creation modal, Smart Album trigger |
| `frontend/src/components/AlbumDetailClient.tsx` | Inline rename, edit rules, Studio link, ZIP download, photo removal |
| `frontend/src/components/SmartAlbumModal.tsx` | Rule editor UI with 250ms debounced live preview |
| `frontend/src/components/AddToAlbumModal.tsx` | Shared picker excluding Smart Albums |
| `frontend/src/lib/albumsService.ts` | `React.cache` + 1-hour global RAM cache |
| `frontend/src/lib/api.ts` | Album CRUD, `previewSmartAlbum`, `albumZipUrl` |
| `backend/app/main.py` | FastAPI `/api/albums*` and `/api/albums/{id}/download` handlers |
| `backend/app/db.py` | `_parse_rules_json`, `_build_smart_album_where`, album CRUD & ZIP path lookup |
| `backend/tests/test_albums_and_locked.py` | Manual album CRUD and `is_locked` isolation tests |
| `backend/tests/test_smart_albums.py` | Smart Album rule matching, preview, and manual-mutation rejection tests |
