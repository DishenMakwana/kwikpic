---
name: explore-scenes
description: Zero-shot CLIP scene and event categorization across 12 curated categories with per-category similarity thresholds and cover mosaics. Use when working on /explore, /explore/[slug], GET /api/explore, GET /api/explore/{slug}, or backend/app/services/explore.py.
status: Verified
routes: ["/explore", "/explore/[slug]"]
apis: ["GET /api/explore", "GET /api/explore/{slug}"]
tables: ["photos", "photo_embeddings"]
mvs: []
last_verified: "2026-12-29"
---

# Feature: Explore Scenes (`explore-scenes`)

## Scope & Boundaries

- **Use when** modifying the 12 curated scene/event categories, prompt templates, default similarity thresholds, `/explore` category cards, `/explore/[slug]` drill-down grids, or `backend/app/services/explore.py`.
- **Do NOT use when** modifying free-text semantic search or hybrid OCR ranking (see `gallery-and-semantic-search`), aesthetic photo scoring (see `best-shots`), or face-based people directories (see `people-and-clustering`).

## A. Feature Overview & Page Docs

Explore Scenes automatically organizes all CLIP-indexed, non-locked library photos into 12 curated visual categories without manual tagging. Each category averages two L2-normalized CLIP text prompts into a single cached prototype vector (`get_category_prompt_matrix`), then scores the visible `float16` embedding matrix in a single matrix multiplication (`filtered_mat @ prompt_matrix.T`).

- Page Doc: [explore.md](../../pages/explore.md) — Route `/explore` (`frontend/src/app/explore/page.tsx`)
- Page Doc: [explore-detail.md](../../pages/explore-detail.md) — Route `/explore/[slug]` (`frontend/src/app/explore/[slug]/page.tsx`)

## B. Complete Functionality

- **12 Exact Curated Categories (`EXPLORE_CATEGORIES`):**

| Slug | Title | Default Threshold |
| :--- | :--- | :---: |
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

- **Summary Grid (`/explore`):** Displays all 12 categories sorted by `(-photo_count, title)` with up to `4` top-scoring cover photo IDs per card, scoped optionally by `folder`.
- **Category Drill-Down (`/explore/[slug]`):** Supports live threshold slider (`0.05..0.90`), folder filter, sorting by `relevance` | `date` | `size`, direction `asc` | `desc`, pagination (`PAGE_SIZE = 120`, API max `500`), lightbox preview, and bulk photo actions.
- **URL State Sync:** `/explore` syncs `folder`; `/explore/[slug]` syncs `folder`, `threshold` (`toFixed(3)`), `sort`, and `order` via `router.replace`.

## C. Business Logic & Key Formulas

### 1. Category Prototype Matrix (`get_category_prompt_matrix`)
For each category `c` in `EXPLORE_CATEGORIES`, encode both `prompts` using `clip_engine.encode_text(prompt)`, average, and L2-normalize:
```text
raw_mean[c] = mean([clip_engine.encode_text(p) for p in c.prompts], axis=0)
proto[c]    = raw_mean[c] / max(norm(raw_mean[c]), 1e-12)
```
Cached in `_prompt_cache[id(clip_engine)]` (guarded by `_prompt_cache_lock`, shape `(12, 512)` float32). Warmed during FastAPI lifespan `_warm_up()` if CLIP model files exist locally.

### 2. Scoring & Filtering (`compute_explore_summary`, `score_explore_category`)
```text
visible_ids            = db.get_visible_photo_id_set(folder_id)   # WHERE is_locked = FALSE
filtered_ids, mat      = filter (clip_photo_ids, clip_matrix) by np.isin(clip_photo_ids, visible_ids)
scores_matrix (N, 12)  = mat @ prompt_matrix.T
matched_indices        = np.where(scores[:, col] >= effective_threshold)[0]
```
- **Summary Cover Mosaic:** Top `4` indices by `np.argsort(-col_scores[matched_indices])[:4]`.
- **Category Ordering:** Sorted by `(-photo_count, title)`.
- **Detail Ordering:**
  - `sort == "relevance"`: ordered by similarity descending (or reversed for `asc`), then DB metadata fetched only for the requested page slice.
  - `sort == "date"`: ordered by `(str(taken_at or ""), photo_id)`.
  - `sort == "size"`: ordered by `(int(file_size or 0), photo_id)`.
- Scores are rounded to `4` decimals.

## D. End-to-End Execution Flow

```mermaid
sequenceDiagram
    participant U as Browser (/explore or /explore/[slug])
    participant N as Next.js SSR / exploreService.ts
    participant A as FastAPI (main.py)
    participant S as explore.py
    participant DB as PostgreSQL + RAM Cache

    U->>N: Navigate with ?folder=&threshold=&sort=&order=
    N->>A: GET /api/explore or GET /api/explore/{slug}
    A->>A: Check explore_cache / explore_detail_cache (TTL 300s)
    alt Cache miss
        par Load embeddings & visible IDs
            A->>DB: load_all_photo_embeddings() (float16 RAM)
            A->>DB: get_visible_photo_id_set(folder_id) [is_locked = FALSE]
        end
        A->>S: compute_explore_summary() / score_explore_category()
        S->>S: mat @ prompt_matrix.T (cached 12x512)
        S-->>A: Counts + cover IDs or sorted (photo_id, sim) pairs
        A->>DB: get_explore_photos_metadata(ids, folder_id) [detail only]
        A->>A: Store in RAM cache (300s TTL)
    end
    A-->>N: ExploreSummaryResponse / ExploreCategoryDetailResponse
    N-->>U: Category cards or photo grid
```

## E. Key Types & Interfaces

From `frontend/src/types/explore.ts`:

```typescript
interface ExploreCategorySummary {
  slug: string;
  title: string;
  description: string;
  photo_count: number;
  cover_photo_ids: number[];
  default_threshold: number;
}

export interface ExploreSummaryResponse {
  folder_id: number | null;
  total_photos: number;
  indexed_photos: number;
  categories: ExploreCategorySummary[];
}

interface ExploreCategoryInfo {
  slug: string;
  title: string;
  description: string;
  default_threshold: number;
}

export type ExploreSortField = "relevance" | "date" | "size";
export type ExploreSortOrder = "asc" | "desc";

export interface ExploreCategoryDetailResponse {
  category: ExploreCategoryInfo;
  threshold: number;
  sort: ExploreSortField;
  order: ExploreSortOrder;
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
  photos: SearchMatch[];
}
```

## F. Frontend & Backend Implementation

- **Routes:**
  - `frontend/src/app/explore/page.tsx` + `loading.tsx` — SSR `Promise.all([getLibraryStats(), fetchExploreSummary({ folderId })])`.
  - `frontend/src/app/explore/[slug]/page.tsx` + `loading.tsx` — SSR `Promise.all([getLibraryStats(), fetchExploreCategoryDetail(...)])`.
- **Components:** `components/explore/ExploreClient.tsx`, `components/explore/ExploreDetailClient.tsx`, `PhotoLightbox.tsx`, `SelectionDock.tsx`, `PageSkeletons.tsx` (`ExploreListSkeleton`, `ExploreDetailSkeleton`).
- **Frontend Service & Cache (`frontend/src/lib/exploreService.ts`):**
  - `explore:summary` / `explore:summaryInFlight` (TTL `CACHE_TTLS.statsIdleMs` = 1 hour).
  - `explore:detail` / `explore:detailInFlight` (TTL `CACHE_TTLS.photosMs` = 1 hour, max `300`).
  - Cleared by `invalidateExploreCache()` (invoked inside `invalidateCache` in `api.ts`).
- **Backend Endpoints (`backend/app/main.py`):**
  - `GET /api/explore` (`folder_id`, `fresh`) — RAM `explore_cache` (TTL `300.0s`).
  - `GET /api/explore/{slug}` (`folder_id`, `threshold` `0.05..0.9`, `sort`, `order`, `limit` `1..500`, `offset`, `fresh`) — RAM `explore_detail_cache` (TTL `300.0s`).
  - Both caches are cleared by `_invalidate_stats_cache()`.

## G. Database Structure & Materialized Views

KwikPic uses **`mvs: []` — no PostgreSQL Materialized Views**. Performance comes from the RAM `float16` CLIP matrix (`_clip_matrix_cache`), cached `(12, 512)` prompt matrix (`explore._prompt_cache`), and `300s` endpoint TTL dictionaries (`explore_cache`, `explore_detail_cache`).

| Table | Key Columns & Constraints | Relevant Indexes |
| :--- | :--- | :--- |
| `photos` | `id SERIAL PK`, `folder_id FK`, `path`, `filename`, `width`, `height`, `file_size`, `format`, `camera_make`, `camera_model`, `is_favorite`, `mtime`, `taken_at`, `is_locked BOOLEAN DEFAULT FALSE` | `idx_photos_folder_id`, `idx_photos_is_locked` (partial) |
| `photo_embeddings` | `photo_id BIGINT PK FK -> photos ON DELETE CASCADE`, `model_name TEXT`, `embedding BYTEA` | PK |

## H. Edge Cases, Guardrails & Verification

- **Unknown Slug:** `score_explore_category()` raises `KeyError(slug)`, mapped to HTTP `404` (`Unknown explore category: {slug}`).
- **Locked Photos Guard:** `get_visible_photo_id_set()` and `get_explore_photos_metadata()` enforce `is_locked = FALSE`.
- **Zero Embeddings:** When `indexed_photos == 0`, returns all 12 categories with `photo_count: 0` and empty `cover_photo_ids` (does not invoke CLIP text encoding).
- **Exact Slug Set:** Never add/rename slugs without keeping `EXPLORE_CATEGORIES`, `CATEGORY_BY_SLUG`, and tests synchronized (`weddings`, `portraits`, `nature`, `architecture`, `night`, `food`, `flowers`, `beach-water`, `vehicles`, `pets`, `festivals`, `travel`).
- **Response Field Note:** Detail photo rows include `face_id: photo_id`, `bbox: [0, 0, 0, 0]`, and `det_score: 1.0` to satisfy `SearchMatch`/lightbox consumers.
- **Verification Commands:**
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && bun x knip
  cd backend && uv run pytest -v tests/test_explore.py
  ```

## I. Source Code References

| File | Responsibility |
| :--- | :--- |
| `backend/app/services/explore.py` | 12 `EXPLORE_CATEGORIES`, cached prompt matrix, summary & single-category scoring |
| `backend/app/main.py` | `GET /api/explore`, `GET /api/explore/{slug}`, `300s` RAM caches |
| `backend/app/db.py` | `load_all_photo_embeddings`, `get_visible_photo_id_set`, `get_explore_photos_metadata` |
| `frontend/src/app/explore/page.tsx` | SSR entrypoint for `/explore` |
| `frontend/src/app/explore/[slug]/page.tsx` | SSR entrypoint for `/explore/[slug]` |
| `frontend/src/components/explore/ExploreClient.tsx` | Category mosaic grid & folder filter |
| `frontend/src/components/explore/ExploreDetailClient.tsx` | Detail grid, threshold slider, sort/order controls, `PAGE_SIZE = 120` |
| `frontend/src/lib/exploreService.ts` | Global TTL + in-flight dedup cache for summary and detail endpoints |
| `frontend/src/types/explore.ts` | `ExploreSummaryResponse`, `ExploreCategoryDetailResponse`, props & sort types |
