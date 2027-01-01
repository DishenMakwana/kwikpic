# Page Doc: Albums List (`/albums`)

> **Parent Feature:** [Albums & Smart Albums (`albums-and-smart-albums`)](../features/albums-and-smart-albums/README.md) · **Last Verified:** 2026-12-29

---

## 1. Route, Entrypoint & Implemented Features

| Property | Value |
| :--- | :--- |
| **URL Route** | `/albums` |
| **Entrypoint File** | [frontend/src/app/albums/(list)/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/albums/(list)/page.tsx) |
| **Dynamic Mode** | `export const dynamic = "force-dynamic";` |
| **Loading Skeleton** | [frontend/src/app/albums/(list)/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/albums/(list)/loading.tsx) -> `<AlbumsListSkeleton />` (`PageSkeletons.tsx`) |
| **URL Search Params** | None |
| **Primary Client View** | [AlbumsClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/AlbumsClient.tsx) + [SmartAlbumModal.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/SmartAlbumModal.tsx) |
| **SSR Parallel Fetch** | `Promise.all([getLibraryStats().catch(() => null), getAlbumsList().catch(() => null)])` |

**Concrete Implemented Features:**
- Responsive album card grid (`1 / 2 / 3 / 4` columns) displaying cover preview (`previewImageUrl`), title, photo count, and **Smart** pill badge when `album.is_smart` is true.
- **New Album** modal for manual albums (`POST /api/albums` with `title`, `description`, `is_smart: false`).
- **New Smart Album** modal (`<SmartAlbumModal />`) supporting dynamic rules (`match`: `"all"` AND / `"any"` OR, `folder_ids`, `person_ids`, `camera_models`, `date_from`, `date_to`, `min_size_mb`, `favorites_only`, plus backend support for `min_megapixels`).
- Debounced (`250 ms`) live preview strip inside `<SmartAlbumModal />` hitting **`POST /api/albums/smart-preview`** (**NOT** `preview-rules`) showing exact match count and up to 4 sample thumbnails.
- Manual **Refresh** button re-fetching both `/api/stats` and `/api/albums`.
- Companion `<AddToAlbumModal />` (used across Gallery/People) filters out smart albums (`!a.is_smart`) since smart albums cannot accept manual photo additions.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
  subgraph PG["PostgreSQL (kwikpic schema)"]
    ALB["albums (rules_json TEXT, is_smart, cover_photo_id)"]
    AP["album_photos (album_id, photo_id, sort_order)"]
    PHOTOS["photos (is_locked = FALSE)"]
    PPM["person_photo_matches"]
  end

  subgraph BE["FastAPI Backend (main.py + db.py)"]
    LIST_API["GET /api/albums"]
    PREV_API["POST /api/albums/smart-preview"]
    CREATE_API["POST /api/albums"]
    WHERE["db._build_smart_album_where()"]
  end

  subgraph SSR["Next.js SSR (albums/(list)/page.tsx)"]
    SVC_ALB["albumsService.getAlbumsList()"]
    SVC_ST["statsService.getLibraryStats()"]
  end

  subgraph UI["Client Components"]
    CLIENT["AlbumsClient.tsx"]
    MODAL["SmartAlbumModal.tsx"]
  end

  ALB --> LIST_API
  AP --> LIST_API
  PHOTOS --> LIST_API
  LIST_API -->|"for each is_smart album"| WHERE --> PHOTOS
  PPM --> WHERE
  LIST_API --> SVC_ALB --> CLIENT
  SVC_ST --> CLIENT
  MODAL -->|"250ms debounce"| PREV_API --> WHERE
  MODAL -->|"submit"| CREATE_API --> ALB
```

---

## 3. Function-by-Function Deep Walkthroughs

### 3.1 `db._build_smart_album_where`
- **Source & Signature:** [backend/app/db.py:3702](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/db.py#L3702) — `_build_smart_album_where(rules: dict | None) -> tuple[str, list]`
- **Inputs (from `SmartAlbumRules` Pydantic model in [main.py:137](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L137)):**

| Rule Field | Type | Default | SQL Predicate Generated |
| :--- | :--- | :--- | :--- |
| `match` | `"all" \| "any"` | `"all"` | Joiner `" OR "` if `"any"` else `" AND "` |
| `folder_ids` | `list[int]` | `[]` | `p.folder_id = ANY(%s)` |
| `person_ids` | `list[int]` | `[]` | `EXISTS (SELECT 1 FROM person_photo_matches ppm WHERE ppm.photo_id = p.id AND ppm.person_id = ANY(%s))` |
| `camera_models` | `list[str]` | `[]` | `COALESCE(TRIM(p.camera_model), '') = ANY(%s)` |
| `favorites_only` | `bool` | `False` | `p.is_favorite = TRUE` |
| `date_from` | `str \| None` | `None` | `COALESCE(p.taken_at, to_timestamp(p.mtime)) >= %s::TIMESTAMPTZ` |
| `date_to` | `str \| None` | `None` | `COALESCE(p.taken_at, to_timestamp(p.mtime)) <= %s::TIMESTAMPTZ` (10-char dates append `T23:59:59Z`) |
| `min_size_mb` | `float \| None` | `None` | `p.file_size >= int(min_size_mb * 1024 * 1024)` |
| `min_megapixels` | `float \| None` | `None` | `(p.width::BIGINT * p.height::BIGINT) >= int(min_megapixels * 1_000_000)` |

- **Step-by-Step Logic:**
  1. Empty rule clauses return `("p.is_locked = FALSE", [])`.
  2. Non-empty clauses always wrap with outer guard: `f"p.is_locked = FALSE AND ({joiner.join(clauses)})"`.
  3. Notice `rules` are stored as **`albums.rules_json TEXT`** (serialized via `json.dumps(rules)` and parsed back via `_parse_rules_json`), **NOT `JSONB`**.

### 3.2 `db.preview_smart_album`
- **Source & Signature:** [backend/app/db.py:3748](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/db.py#L3748) — `preview_smart_album(self, rules: dict | None) -> dict`
- Runs `COUNT(*)::INTEGER AS c` plus `SELECT p.id ... ORDER BY COALESCE(p.taken_at, to_timestamp(p.mtime)) DESC, p.id DESC LIMIT 4`.
- Returns `{ "total": int, "sample_photo_ids": list[int] }`.

### 3.3 `db.list_albums`
- **Source & Signature:** [backend/app/db.py:3786](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/db.py#L3786)
- Computes cover photo via `COALESCE(valid unlocked a.cover_photo_id, first unlocked photo ordered by sort_order ASC, added_at DESC)`.
- Aggregates manual `photo_count` via `LEFT JOIN album_photos` + `LEFT JOIN photos p ON p.id = ap.photo_id AND p.is_locked = FALSE`.
- For every album where `album["is_smart"] == True`, dynamically calls `self.preview_smart_album(album.get("rules"))` to overwrite `photo_count` and fill `cover_photo_id` from `sample_photo_ids[0]` if unset.

### 3.4 `SmartAlbumModal` Live Preview & Hydration
- **Source:** [frontend/src/components/SmartAlbumModal.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/SmartAlbumModal.tsx)
- When `open` flips true, loads `fetchPeople()` and `fetchLibraryInsights()` (extracting up to 10 camera models excluding `"Unknown / No EXIF"`).
- Debounces `previewSmartAlbum(rules)` by `250 ms` whenever `rules` changes.

---

## 4. UI-to-Code Lineage Matrix

| Visible UI Element | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Header album count | `AlbumsClient` | `albums.length` | `getAlbumsList` / `fetchAlbums` | `GET /api/albums` |
| Card cover image | `AlbumsClient` | `album.cover_photo_id` | `previewImageUrl` (`db.list_albums`) | `albums.cover_photo_id` or `sample_photo_ids[0]` |
| Smart badge pill | `AlbumsClient` | `album.is_smart` | `db._serialize_album` | `albums.is_smart` |
| Card photo count | `AlbumsClient` | `album.photo_count` | `COUNT` or `preview_smart_album` | `album_photos` or dynamic `photos` query |
| Smart modal match count | `SmartAlbumModal` | `preview.total` | `previewSmartAlbum` (`POST /api/albums/smart-preview`) | `db.preview_smart_album` |
| Smart modal thumbnail strip | `SmartAlbumModal` | `preview.sample_photo_ids[]` | `previewImageUrl(pid)` | `POST /api/albums/smart-preview` |
| Camera model chips | `SmartAlbumModal` | `insRes.cameras[].name` | `fetchLibraryInsights` | `GET /api/insights` |
| Folder label chips | `SmartAlbumModal` | `folder.display_name` / path basename | `.split(/[/\\]/).pop()` | `stats.synced_folders` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params / Sync:** None on `/albums`.
- **Caches:**
  - Client `fetchAlbums()` in `api.ts` caches `"albums:list"` in `memoryCache` + `sessionStorage` with `CACHE_TTLS.albumsMs` (`3_600_000 ms` / 1 hour).
  - SSR `getAlbumsList()` in [frontend/src/lib/albumsService.ts:35](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/lib/albumsService.ts#L35) uses `getGlobalCache("albums:list")` and checks `CACHE_TTLS.statsIdleMs` (`3_600_000 ms` / 1 hour).
- **Backend RAM Cache:** None for `/api/albums*`; live queries execute against PostgreSQL.
- **Invalidation:** `createAlbum`, `updateAlbum`, `deleteAlbum`, `addPhotosToAlbum`, and `removePhotosFromAlbum` all call `invalidateCache("albums:", "albums")`, which clears `albumsService` and `studioService` (`clearStudioCache()`) and posts `{ scope: "albums" }` to `/api/cache/invalidate`.
- **PostgreSQL Materialized Views:** **None** (`mvs: []`).

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT call `POST /api/albums/preview-rules`:** The live endpoint is **`POST /api/albums/smart-preview`**.
- **Do NOT treat `albums.rules_json` as PostgreSQL `JSONB`:** The column type is **`TEXT`** containing serialized JSON parsed with `json.loads`.
- **Do NOT bypass `p.is_locked = FALSE` in `_build_smart_album_where`:** Even when `match: "any"`, locked photos must remain excluded via the outer `AND (...)` wrapper.
- **Do NOT show smart albums in `<AddToAlbumModal />`:** Backend rejects manual `POST`/`DELETE /api/albums/{id}/photos` on smart albums with HTTP `400`.
- **Do NOT use `/` path split when deriving folder chip labels:** Always use `/[/\\]/`.

---

## 7. Extension Playbook & Source References

1. To expose `min_megapixels` in the UI (already supported by backend `SmartAlbumRules` and `_build_smart_album_where`), add a numeric input bound to `rules.min_megapixels` in `SmartAlbumModal.tsx`.
2. To add a new smart rule field (e.g., `has_gps: bool`), add it to: `SmartAlbumRules` (`main.py`), `db._build_smart_album_where` (`db.py`), `SmartAlbumRules` (`frontend/src/types/face-search.ts`), and `SmartAlbumModal.tsx`.
3. Verify with `cd frontend && npm run lint && npx tsc --noEmit && bun x knip && npm run build` and `cd backend && uv run pytest -v`.

| File | Responsibility |
| :--- | :--- |
| [frontend/src/app/albums/(list)/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/albums/(list)/page.tsx) | SSR entrypoint fetching stats and albums |
| [frontend/src/app/albums/(list)/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/albums/(list)/loading.tsx) | Loading boundary (`<AlbumsListSkeleton />`) |
| [frontend/src/components/AlbumsClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/AlbumsClient.tsx) | Album grid, manual create modal, smart album modal host |
| [frontend/src/components/SmartAlbumModal.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/SmartAlbumModal.tsx) | Rule builder with 250ms debounced `smart-preview` strip |
| [frontend/src/components/AddToAlbumModal.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/AddToAlbumModal.tsx) | Picker modal filtering out smart albums |
| [frontend/src/lib/albumsService.ts](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/lib/albumsService.ts) | SSR `React.cache` + `getGlobalCache` service |
| [backend/app/db.py:3702-3888](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/db.py#L3702-L3888) | `_build_smart_album_where`, `preview_smart_album`, `list_albums`, `create_album` |
| [backend/app/main.py:2576-2605](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L2576-L2605) | `/api/albums`, `/smart-preview`, create endpoints |
