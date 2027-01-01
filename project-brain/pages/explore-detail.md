# Page: Explore Category Detail (`/explore/[slug]`)

## 1. Route, Entrypoint & Implemented Features

- **Route:** `/explore/[slug]`
- **Page File:** `frontend/src/app/explore/[slug]/page.tsx` (`export const dynamic = "force-dynamic"`)
- **Loading Skeleton:** `frontend/src/app/explore/[slug]/loading.tsx` -> `<ExploreDetailSkeleton />` (also `<Suspense fallback={<ExploreDetailSkeleton />}>`)
- **Owning Feature Doc:** [`project-brain/features/explore-scenes/README.md`](../features/explore-scenes/README.md)
- **Valid Slugs (exact 12):** `weddings`, `portraits`, `nature`, `architecture`, `night`, `food`, `flowers`, `beach-water`, `vehicles`, `pets`, `festivals`, `travel` (unknown slug returns HTTP `404` from FastAPI).
- **URL Search Params:**

| Param | Allowed Values | Default | Reader | Writer |
| :--- | :--- | :--- | :--- | :--- |
| `folder` | Positive integer (`> 0`) | `null` | `page.tsx`, `ExploreDetailClient.tsx` | `router.replace` via `applyParams` |
| `threshold` | Float (`0.05`–`0.9` in SSR/API; slider UI `0.18`–`0.34`, step `0.005`) | Category `default_threshold` (`0.23`, `0.235`, or `0.24`) | `page.tsx`, `ExploreDetailClient.tsx` | `router.replace` (`toFixed(3)`) on slider `onMouseUp`/`onTouchEnd` |
| `sort` | `relevance` \| `date` \| `size` | `relevance` | `page.tsx`, `ExploreDetailClient.tsx` | `router.replace` via `applyParams` |
| `order` | `desc` \| `asc` | `desc` | `page.tsx`, `ExploreDetailClient.tsx` | `router.replace` via `applyParams` |

- **Implemented Features:**
  - Back button linking to `/explore` (preserving `?folder=<id>` when active).
  - Match strictness range slider (`0.18`–`0.34`, step `0.005`, displays `Math.round(threshold * 100)%`) triggering fetch on mouse/touch release (`onMouseUp` / `onTouchEnd`).
  - Searchable **All Folders** dropdown (with search box when `syncedFolders.length > 6`).
  - Sort dropdown offering 5 presets: **Best Match** (`relevance/desc`), **Newest** (`date/desc`), **Oldest** (`date/asc`), **Largest** (`size/desc`), **Smallest** (`size/asc`).
  - Paginated `PhotoTimelineView` (`PAGE_SIZE = 120`) with `IntersectionObserver` infinite scroll (`rootMargin: "400px"`). Groups by date only when `sort === "date"`; displays similarity badge only when `sort === "relevance"`.
  - Selection dock (`SelectionDock`): Select All, Favorite/Unfavorite, Add to Album (`AddToAlbumModal`), Open in Studio (`/studio?ids=...` capped at 40 IDs), Download ZIP (`POST /api/photos/download-zip`), Delete to Trash (`POST /api/photos/bulk-delete` via `send2trash`).
  - Full-screen `PhotoLightbox` (`showSimilarity={sort === "relevance"}`) whose `onDeletePhoto` removes deleted item, decrements `total`, and calls `invalidateExploreCache()`.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
sequenceDiagram
    participant U as Browser (/explore/[slug])
    participant SSR as app/explore/[slug]/page.tsx
    participant ES as lib/exploreService.ts
    participant API as FastAPI GET /api/explore/{slug}
    participant EXP as services/explore.py
    participant DB as PostgreSQL + RAM Embeddings

    U->>SSR: GET /explore/weddings?folder=2&threshold=0.235&sort=relevance&order=desc
    par Parallel SSR
        SSR->>API: GET /api/stats (via statsService)
        SSR->>ES: fetchExploreCategoryDetail(limit=120, offset=0)
    end
    ES->>API: GET /api/explore/weddings?folder_id=2&threshold=0.235&sort=relevance&order=desc&limit=120&offset=0
    API->>API: Check RAM explore_detail_cache (TTL 300s)
    par Cache Miss
        API->>DB: load_all_photo_embeddings()
        API->>DB: get_visible_photo_id_set(folder_id)
    end
    API->>EXP: score_explore_category(slug, ids, mat, visible_ids, clip_engine, threshold)
    EXP-->>API: (ExploreCategorySpec, sorted (photo_id, sim) pairs)
    API->>DB: get_explore_photos_metadata(page_ids or all_ids, folder_id)
    DB-->>API: photo metadata rows (is_locked = FALSE)
    API-->>ES: ExploreCategoryDetailResponse
    SSR-->>U: ExploreDetailClient(...)
```

---

## 3. Function-by-Function Deep Walkthroughs

### `ExploreDetailPage({ params, searchParams })` (`frontend/src/app/explore/[slug]/page.tsx`)
- **Inputs:** Route `slug`, query params `folder`, `threshold` (validated `0.05 <= t <= 0.9`), `sort` (`date` \| `size` \| `relevance`), `order` (`asc` \| `desc`).
- **Logic:** Awaits `params` and `searchParams` in parallel, then fetches `getLibraryStats()` and `fetchExploreCategoryDetail({ slug, folderId, threshold, sort, order, limit: 120, offset: 0 })` in parallel via `Promise.all`.

### `score_explore_category(slug, clip_photo_ids, clip_matrix, visible_photo_ids, clip_engine, threshold)` (`backend/app/services/explore.py`)
- **Step-by-Step Logic:**
  1. Looks up `slug` in `CATEGORY_BY_SLUG`; raises `KeyError` (mapped to HTTP `404`) if invalid.
  2. Sets `effective_threshold = float(threshold) if threshold is not None else cat.default_threshold`.
  3. Intersects embeddings with `visible_photo_ids` (enforces `is_locked = FALSE` + `folder_id`).
  4. Computes `col_scores = filtered_mat @ prompt_matrix[cat_idx]` where `prompt_matrix[cat_idx]` is the L2-normalized mean of the category's 2 CLIP prompts.
  5. Filters `col_scores >= effective_threshold`, sorts descending with `np.argsort(-col_scores[matched_indices])`, and returns `(cat, [(photo_id, round(score, 4)), ...])`.

### `get_explore_category_detail(...)` (`backend/app/main.py`)
- **Pagination & Sorting Precedence:**
  - When `sort == "relevance"`: slices `scored_pairs` (or reversed for `asc`) **first**, then queries `db.get_explore_photos_metadata(page_ids, folder_id)` for only that page (`limit` rows).
  - When `sort in ("date", "size")`: fetches `db.get_explore_photos_metadata(all_ids, folder_id)` for all matched IDs, sorts in Python by `(file_size, photo_id)` or `(taken_at, photo_id)`, then slices `[offset : offset + limit]`.
- **DTO Normalization:** Maps each row to `SearchMatch`-compatible shape setting `face_id = photo_id`, `similarity = score_map[photo_id]`, `bbox = [0, 0, 0, 0]`, `det_score = 1.0`.

### `db.get_explore_photos_metadata(photo_ids, folder_id)` (`backend/app/db.py`)
- **SQL:** Queries `photos p` where `p.id = ANY(%s) AND p.is_locked = FALSE` (plus optional `AND p.folder_id = %s`). Returns `photo_id`, `folder_id`, `path`, `filename`, `width`, `height`, `file_size`, `format`, `camera_make`, `camera_model`, `is_favorite`, `mtime`, and `COALESCE(p.taken_at, to_timestamp(p.mtime)) AS taken_at` (ISO-formatted).

---

## 4. UI-to-Code Lineage Matrix

| UI Element / Control | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Title & description | `ExploreDetailClient.tsx` | `detail.category.title`, `description` | `CATEGORY_BY_SLUG[slug]` | `GET /api/explore/{slug}` |
| Match count subtitle | `ExploreDetailClient.tsx` | `total` | `len(scored_pairs)` | `GET /api/explore/{slug}` |
| Match strictness slider | `ExploreDetailClient.tsx` | `threshold` (`0.18`–`0.34`) | `applyParams()` -> `score_explore_category()` | `GET /api/explore/{slug}?threshold=...` |
| Folder dropdown | `ExploreDetailClient.tsx` | `stats.synced_folders[]`, URL `folder` | `getFolderLabel()` (`/[/\\]/`) | `GET /api/stats` |
| Sort dropdown | `ExploreDetailClient.tsx` | URL `sort`, `order` | `get_explore_category_detail()` | `GET /api/explore/{slug}?sort=&order=` |
| Photo grid / date timeline | `PhotoTimelineView.tsx` | `photos[]` (`photo_id`, `similarity`, `taken_at`, `is_favorite`) | `score_explore_category()` + `get_explore_photos_metadata()` | `GET /api/thumbnails/{id}` |
| SelectionDock | `SelectionDock.tsx` | `actions.selectedIds` | `usePhotoActions` | `POST /api/photos/favorite`, `/download-zip`, `/bulk-delete` |
| Lightbox | `PhotoLightbox.tsx` | `lightboxIndex` | `onDeletePhoto` -> `invalidateExploreCache()` | `GET /api/images/{id}` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** `folder`, `threshold` (`toFixed(3)`), `sort`, `order` (synced via `router.replace('/explore/' + slug + '?' + next, { scroll: false })`).
- **`getGlobalCache` Buckets (`exploreService.ts`):**
  - `explore:detail`, `explore:detailInFlight` (`BoundedMap`, max `300`, TTL `CACHE_TTLS.photosMs` = 1h).
  - Key: `detail:${slug}:${folderId ?? "all"}:${threshold ?? "def"}:${sort}:${order}:${limit}:${offset}`.
- **Backend RAM Caches:**
  - `explore_detail_cache` keyed by `(slug, folder_id, threshold, sort, order, limit, offset)` (TTL **`300.0s`** / 5 min).
  - `_prompt_cache` (`(12, 512)` CLIP matrix) in `explore.py`.
  - `db._clip_matrix_cache` (`float16`).
- **`invalidateCache` Triggers:** Deleting via lightbox calls `invalidateExploreCache()`. Mutations in `api.ts` with scope `"all"` or `"photos"` call `invalidateExploreCache()`. Backend `_invalidate_stats_cache()` clears `explore_detail_cache`.
- **PostgreSQL Materialized Views:** **None.** KwikPic has **no** PostgreSQL Materialized Views (`mvs: []`).

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT** trigger `applyParams` on slider `onChange` — keep API fetches on `onMouseUp`/`onTouchEnd` to avoid flooding `/api/explore/{slug}` during drags.
- **Do NOT** accept arbitrary unvalidated slugs — FastAPI raises HTTP `404` for slugs outside the 12 exact `EXPLORE_CATEGORIES`.
- **Do NOT** skip `is_locked = FALSE` in `get_visible_photo_id_set` or `get_explore_photos_metadata`.
- **Do NOT** hardcode `0.235` as the sole threshold — `portraits`/`nature` default to `0.23`, `vehicles`/`pets` default to `0.24`.
- **Do NOT** lose the `?folder=` param when navigating back to `/explore`.

---

## 7. Extension Playbook & Source References

**Adding a new sort field (e.g., `filename`):**
1. Update the `sort` regex pattern in `GET /api/explore/{slug}` (`backend/app/main.py`) and add the sort branch in the `else` block.
2. Extend `ExploreSortField` in `frontend/src/types/explore.ts`.
3. Add option to `SORT_OPTIONS` in `ExploreDetailClient.tsx` and allowlist it in `frontend/src/app/explore/[slug]/page.tsx`.
4. Verify:
   ```bash
   cd frontend && npx tsc --noEmit && npm run lint && bun x knip
   cd ../backend && uv run pytest -v
   ```

| File | Responsibility |
| :--- | :--- |
| `frontend/src/app/explore/[slug]/page.tsx` | SSR entrypoint validating `slug`, `folder`, `threshold`, `sort`, `order` |
| `frontend/src/app/explore/[slug]/loading.tsx` | Route skeleton (`ExploreDetailSkeleton`) |
| `frontend/src/components/explore/ExploreDetailClient.tsx` | Threshold slider, folder/sort dropdowns, infinite scroll, selection dock, lightbox |
| `frontend/src/components/PhotoTimelineView.tsx` | Date-grouped or flat ranked photo grid |
| `frontend/src/lib/exploreService.ts` | `explore:detail` cache (`maxSize=300`, 1h TTL) + `fetchExploreCategoryDetail` |
| `frontend/src/types/explore.ts` | `ExploreCategoryDetailResponse`, `ExploreSortField`, `ExploreSortOrder` |
| `backend/app/main.py` | `GET /api/explore/{slug}` with `300s` RAM cache |
| `backend/app/services/explore.py` | `score_explore_category`, `CATEGORY_BY_SLUG` |
| `backend/app/db.py` | `load_all_photo_embeddings`, `get_visible_photo_id_set`, `get_explore_photos_metadata` |
