# Page: Explore Scenes & Things (`/explore`)

## 1. Route, Entrypoint & Implemented Features

- **Route:** `/explore`
- **Page File:** `frontend/src/app/explore/page.tsx` (`export const dynamic = "force-dynamic"`)
- **Loading Skeleton:** `frontend/src/app/explore/loading.tsx` -> `<ExploreListSkeleton />` (also `<Suspense fallback={<ExploreListSkeleton />}>`)
- **Owning Feature Doc:** [`project-brain/features/explore-scenes/README.md`](../features/explore-scenes/README.md)
- **URL Search Params:**

| Param | Allowed Values | Default | Reader | Writer |
| :--- | :--- | :--- | :--- | :--- |
| `folder` | Positive integer (`Number.isFinite && > 0`) | `null` | `explore/page.tsx` & `ExploreClient.tsx` | `router.replace("/explore?folder=...", { scroll: false })` |

- **Implemented Features:**
  - Auto-organized grid of **12 curated visual categories** powered by local CLIP zero-shot prompt vectors:
    `weddings`, `portraits`, `nature`, `architecture`, `night`, `food`, `flowers`, `beach-water`, `vehicles`, `pets`, `festivals`, `travel`.
  - Each category card shows a **2×2 cover collage** when `cover_photo_ids.length >= 4`, a single top-match cover when `1..3`, or its category Lucide icon when `0`, plus a floating match count badge, title, and description.
  - Categories sorted descending by `photo_count` (tie-break alphabetical `title`).
  - Searchable **All Folders** dropdown (with search box when `syncedFolders.length > 6`), forwarding `?folder=<id>` onto category links (`/explore/{slug}?folder=<id>`).
  - **Refresh** button passing `fresh=true` to bypass both client `explore:summary` cache and backend `explore_cache`.
  - Empty state when `indexed_photos === 0` linking to `/library` ("Go to Photo Library").
  - Header subtitle reporting total AI-searchable (`indexed_photos`) photo count.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
    URL["/explore?folder=<id>"] --> SSR["explore/page.tsx (Promise.all)"]
    SSR --> SS["statsService.getLibraryStats()"]
    SSR --> ES["exploreService.fetchExploreSummary()"]
    ES --> API["GET /api/explore?folder_id=&fresh="]
    API --> CACHE["RAM explore_cache (TTL 300s)"]
    CACHE -->|miss / fresh| PAR["asyncio.gather"]
    PAR --> DB1["db.load_all_photo_embeddings() (RAM float16)"]
    PAR --> DB2["db.get_visible_photo_id_set(folder_id)"]
    DB1 --> SCORE["explore.compute_explore_summary()"]
    DB2 --> SCORE
    SCORE --> PM["get_category_prompt_matrix() (12 x 512 cached)"]
    SCORE --> API
    API --> ES
    ES --> UI["ExploreClient (12 Category Cards)"]
    UI -->|Click card| DET["/explore/[slug]?folder=<id>"]
```

---

## 3. Function-by-Function Deep Walkthroughs

### `ExplorePage({ searchParams })` (`frontend/src/app/explore/page.tsx`)
- **Logic:** Validates `folder` as finite integer `> 0`. Runs `Promise.all([getLibraryStats().catch(() => null), fetchExploreSummary({ folderId }).catch(() => null)])` and renders `<ExploreClient>` inside `<Suspense fallback={<ExploreListSkeleton />}>`.

### `get_category_prompt_matrix(clip_engine)` (`backend/app/services/explore.py`)
- **Input:** `clip_engine: ClipEngine`.
- **Logic:** Cached per `id(clip_engine)` behind `_prompt_cache_lock`. For each of the 12 `EXPLORE_CATEGORIES`:
  1. Encodes all prompts (2 prompts per category) via `clip_engine.encode_text(prompt)`.
  2. Computes the element-wise mean vector and L2-normalizes it:
     $$\hat{p}_c = \mathrm{L2}\!\left(\frac{1}{|P_c|}\sum_{t \in P_c} E(t)\right)$$
  3. Stacks into a `(12, 512)` `float32` matrix warmed during FastAPI `lifespan` startup when CLIP is locally available.

### `EXPLORE_CATEGORIES` Exact Thresholds (`backend/app/services/explore.py`)

| Slug | Title | Default Threshold |
| :--- | :--- | :--- |
| `weddings` | Weddings & Ceremonies | `0.235` |
| `portraits` | Portraits & Group Shots | `0.23` |
| `nature` | Landscapes & Nature | `0.23` |
| `architecture` | Architecture & Places | `0.235` |
| `night` | Night & Fireworks | `0.235` |
| `food` | Food & Dining | `0.235` |
| `flowers` | Flowers & Gardens | `0.235` |
| `beach-water` | Beach & Water | `0.235` |
| `vehicles` | Cars & Vehicles | `0.24` |
| `pets` | Pets & Animals | `0.24` |
| `festivals` | Festivals & Celebrations | `0.235` |
| `travel` | Travel & Trips | `0.235` |

### `compute_explore_summary(clip_photo_ids, clip_matrix, visible_photo_ids, clip_engine)` (`backend/app/services/explore.py`)
- **Step-by-Step Logic:**
  1. Intersects cached `clip_photo_ids` against `visible_photo_ids` (which already excludes `is_locked = TRUE` and respects `folder_id`).
  2. If `indexed_photos == 0`, returns all 12 categories with `photo_count: 0` and empty `cover_photo_ids`.
  3. Computes matrix product `scores = filtered_mat @ prompt_matrix.T` of shape `(N, 12)`.
  4. For each category column `col_idx`:
     - Counts rows where `col_scores >= cat.default_threshold`.
     - Picks top 4 highest-scoring `photo_id`s via `np.argsort(-col_scores[matched_indices])[:4]` as `cover_photo_ids`.
  5. Sorts output list by `(-photo_count, title)`.
- **Return -> UI Mapping:**

| Return Field | UI Display |
| :--- | :--- |
| `indexed_photos` | Header subtitle & empty-state check |
| `categories[].slug` | Card `<Link href="/explore/{slug}">` & `CATEGORY_ICONS` lookup |
| `categories[].title` / `description` | Card heading & 2-line description |
| `categories[].photo_count` | Top-right pill badge on card thumbnail |
| `categories[].cover_photo_ids` | 2×2 collage (`>=4`), single image (`1–3`), or icon fallback (`0`) |

---

## 4. UI-to-Code Lineage Matrix

| UI Element / Card / Control | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Header subtitle | `ExploreClient.tsx` | `summary.indexed_photos` | `compute_explore_summary()` | `GET /api/explore` (`photo_embeddings` ∩ `photos`) |
| Folder dropdown | `ExploreClient.tsx` | `stats.synced_folders[]`, URL `folder` | `getFolderLabel()` (`/[/\\]/`) | `GET /api/stats` |
| Refresh button | `ExploreClient.tsx` | `fresh=true` | `loadSummary(folderId, true)` | `GET /api/explore?fresh=true` |
| Empty state | `ExploreClient.tsx` | `summary.indexed_photos === 0` | Conditional render | Links to `/library` |
| 12 Category cards | `ExploreClient.tsx` | `categories[]` (`slug`, `title`, `description`, `photo_count`, `cover_photo_ids`) | `compute_explore_summary()` | `GET /api/explore`, `GET /api/thumbnails/{id}` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** `folder` (synced via `router.replace(..., { scroll: false })`).
- **`getGlobalCache` Buckets (`exploreService.ts`):**
  - `explore:summary`, `explore:summaryInFlight` (`BoundedMap`, max `200`, TTL `CACHE_TTLS.statsIdleMs` = `3_600_000ms` / 1h).
  - Key format: `summary:${folderId ?? "all"}`.
  - Note: `exploreService.ts` does **not** wrap functions in `React.cache(...)`.
- **Backend RAM Caches:**
  - `explore_cache` (`dict[int | None, tuple[float, dict]]`, TTL **`300.0s`** / 5 min) in `main.py`.
  - `_prompt_cache` (`(12, 512)` category prompt matrix) in `explore.py`.
  - `db._clip_matrix_cache` (`float16` embeddings matrix).
- **`invalidateCache` Triggers:**
  - `invalidateExploreCache()` is invoked from `invalidateCache` in `api.ts` on `"all"` or `"photos"` scope mutations (favorites, deletes, scans, syncs).
  - Backend `_invalidate_stats_cache()` clears `explore_cache` and `explore_detail_cache`.
- **PostgreSQL Materialized Views:** **None.** KwikPic has **no** PostgreSQL Materialized Views (`mvs: []`).

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT** invent extra or renamed category slugs — the exact 12 slugs in `EXPLORE_CATEGORIES` must match `CATEGORY_ICONS` in `ExploreClient.tsx` (`weddings`, `portraits`, `nature`, `architecture`, `night`, `food`, `flowers`, `beach-water`, `vehicles`, `pets`, `festivals`, `travel`).
- **Do NOT** skip `db.get_visible_photo_id_set(folder_id)` intersection — it enforces `photos.is_locked = FALSE` and active folder scoping before matrix multiplication.
- **Do NOT** assume `photos` without CLIP embeddings appear in Explore; `indexed_photos` counts only embedded visible photos.
- **Do NOT** split folder paths with `/` alone — use `/[/\\]/` for Windows compatibility.

---

## 7. Extension Playbook & Source References

**Adding a 13th Explore category:**
1. Append a new `ExploreCategorySpec(slug, title, description, prompts, default_threshold)` to `EXPLORE_CATEGORIES` in `backend/app/services/explore.py` (clear `_prompt_cache` / restart server).
2. Add the matching Lucide icon mapping to `CATEGORY_ICONS` in `frontend/src/components/explore/ExploreClient.tsx`.
3. Add backend test verifying `GET /api/explore` and `GET /api/explore/<new-slug>`.
4. Verify:
   ```bash
   cd frontend && npx tsc --noEmit && npm run lint && bun x knip
   cd ../backend && uv run pytest -v
   ```

| File | Responsibility |
| :--- | :--- |
| `frontend/src/app/explore/page.tsx` | SSR entrypoint calling `getLibraryStats` + `fetchExploreSummary` |
| `frontend/src/app/explore/loading.tsx` | Route skeleton (`ExploreListSkeleton`) |
| `frontend/src/components/explore/ExploreClient.tsx` | 12-card grid, folder filter, refresh, empty state |
| `frontend/src/lib/exploreService.ts` | `explore:summary` cache (1h TTL) + `fetchExploreSummary` |
| `frontend/src/types/explore.ts` | `ExploreSummaryResponse`, `ExploreCategoryItem`, `ExploreClientProps` |
| `backend/app/main.py` | `GET /api/explore` with `300s` RAM cache |
| `backend/app/services/explore.py` | `EXPLORE_CATEGORIES`, `get_category_prompt_matrix`, `compute_explore_summary` |
| `backend/app/db.py` | `load_all_photo_embeddings`, `get_visible_photo_id_set` |
