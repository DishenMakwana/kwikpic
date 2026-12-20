# Implementation Plan: Option A — AI "Things & Scenes" Explorer (`/explore`)

> **Status:** Ready for Review  
> **Feature Origin:** Option A from [`project-brain/tasks/next-feature-candidates.md`](./next-feature-candidates.md)  
> **Routes:** `/explore` (Category Directory) & `/explore/[slug]` (Category Photo Grid)  
> **Sidebar:** **Explore** (`Compass` icon)  
> **Goal:** Automatically organize the user's library into browsable visual categories (*Weddings & Ceremonies, Landscapes & Nature, Food & Dining, Portraits & People, Night & Fireworks, Architecture & Travel, Pets & Animals, Vehicles & Transport, Flowers & Gardens, Celebrations & Stage*) using KwikPic's **already-computed CLIP embeddings** (`photo_embeddings`)—zero extra ML models, zero re-indexing required.

---

## 1. Research & Codebase Audit

### 1.1 Existing CLIP Infrastructure (`backend/app/db.py`, `backend/app/services/clip_engine.py`, `backend/app/main.py`)
- **Stored Vectors:** `photo_embeddings` (`photo_id BIGINT PRIMARY KEY`, `model_name TEXT`, `embedding BYTEA`).
- **In-Memory Matrix Cache:** `Database` already maintains `_clip_photo_ids_cache` and `_clip_matrix_cache` (normalized `float32` matrix of all `is_locked = FALSE` photos), invalidated automatically on deletes/locks/syncs via `invalidate_clip_cache()`.
- **Text Encoder:** `ClipEngine` (`resolved_clip_engine`) encodes text prompts into normalized `512`-dim CLIP vectors.
- **Performance:** Encoding 10–12 category prompt templates once (and caching the prompt vectors in memory) + a single NumPy matrix multiplication (`clip_matrix @ category_vectors.T`) scores **17,000+ photos across all categories in ~10–20 ms** without touching disk!

### 1.2 Why Prompt Ensembling Matters for Accuracy
- Single-word prompts (e.g. `"wedding"`) underperform compared to **multi-prompt ensembling** (averaging normalized embeddings of 2–3 descriptive CLIP templates per category, e.g. `"a photo of an Indian wedding ceremony, bride and groom, traditional attire"` + `"a photo of wedding guests celebrating"`).
- Using a calibrated cosine similarity threshold per category (default `~0.24–0.26`) with optional **strictness / match slider** on `/explore/[slug]` prevents false positives (same lesson learned from Gallery semantic search!).

---

## 2. Category Taxonomy (10 Curated Scenes & Things)

| Slug | Display Title | Icon | Multi-Prompt Ensemble (Averaged & L2-Normalized) |
|---|---|---|---|
| `weddings` | Weddings & Ceremonies | `Heart` | `"a photo of a wedding ceremony, bride and groom, traditional wedding attire"`, `"a photo of wedding guests, mandap, haldi or sangeet celebration"` |
| `nature` | Landscapes & Nature | `Trees` | `"a scenic landscape photo of mountains, forests, lakes, or sunrise"`, `"a photo of nature, greenery, sky, or ocean"` |
| `food` | Food & Dining | `Utensils` | `"a close-up photo of delicious food, meal, dessert, or restaurant dish"`, `"a photo of a dining table with food and drinks"` |
| `portraits` | Portraits & Group Shots | `UserCheck` | `"a portrait photo of a person smiling at the camera"`, `"a group photo of friends or family posing together"` |
| `night` | Night & Fireworks | `MoonStar` | `"a night photo with city lights, glowing lamps, or fireworks"`, `"an evening outdoor photo with warm decorative lights"` |
| `architecture` | Architecture & Places | `Landmark` | `"a photo of historic architecture, temple, palace, or city buildings"`, `"a travel photo of monuments, streets, or interior design"` |
| `flowers` | Flowers & Gardens | `Flower2` | `"a photo of colorful flowers, blossoms, or flower garlands"`, `"a close-up photo of blooming flowers in a garden"` |
| `vehicles` | Cars & Vehicles | `Car` | `"a photo of a car, motorcycle, or vehicle on the road"`, `"a photo of an automobile, bike, or transport"` |
| `pets` | Pets & Animals | `PawPrint` | `"a photo of a cute dog, cat, bird, or animal"`, `"a wildlife or pet portrait"` |
| `beach-water` | Beach & Water | `Waves` | `"a photo of a beach, ocean waves, swimming pool, or waterpark"`, `"people enjoying water, river, or seaside vacation"` |

---

## 3. Backend Implementation Plan

### 3.1 New Service (`backend/app/services/explore.py` [NEW])
- Define `EXPLORE_CATEGORIES` dataclass/list with `slug`, `title`, `description`, `prompts`, `default_threshold`.
- `get_category_prompt_matrix(clip_engine: ClipEngine) -> np.ndarray`: Lazily encodes & averages each category's prompt embeddings once, L2-normalizes rows, and caches in memory.
- `compute_explore_summary(clip_photo_ids, clip_matrix, clip_engine, folder_id=None) -> list[dict]`:
  - Computes `scores = clip_matrix @ prompt_matrix.T` (`N × 10`).
  - For each category, counts matches `>= threshold`, selects top 4 highest-scoring `photo_id`s as **collage cover thumbnails** (`cover_photo_ids`), and returns sorted categories (non-empty categories first, descending by `photo_count`).
- `query_explore_category(slug, clip_photo_ids, clip_matrix, clip_engine, threshold=None, sort="relevance", order="desc", folder_id=None, limit=120, offset=0) -> dict`:
  - Scores matching photos for `slug`, filters `score >= threshold` (and optional `folder_id`), supports sorting by **`relevance` (CLIP score)**, **`date`**, or **`size`**, and paginates (`limit`, `offset`).

### 3.2 Database Helpers (`backend/app/db.py`)
- Add `get_explore_photos_metadata(self, photo_ids: list[int], folder_id: int | None = None) -> list[dict]`:
  - Fetches photo metadata (`id`, `filename`, `path`, `width`, `height`, `file_size`, `format`, `taken_at`, `mtime`, `camera_make`, `camera_model`, `is_favorite`, `folder_id`) for matched IDs where `is_locked = FALSE` (and optional `folder_id`).
- Add `get_clip_photo_ids_for_folder(self, folder_id: int) -> set[int]`: Fast filter when scoping `/explore` to a specific folder.

### 3.3 API Endpoints (`backend/app/main.py`)
- `GET /api/explore`:
  - Optional query param: `folder_id: int | None = None`, `fresh: bool = False`.
  - Cached in `explore_cache` (60s TTL, cleared in `_invalidate_stats_cache()` and after CLIP backfill progress).
  - Returns `{ indexed_photos, total_photos, categories: [{ slug, title, description, photo_count, cover_photo_ids, default_threshold }] }`.
- `GET /api/explore/{slug}`:
  - Query params: `folder_id`, `threshold`, `sort=relevance|date|size`, `order=desc|asc`, `limit=120`, `offset=0`.
  - Returns `{ category, total, limit, offset, has_more, photos: [...] }`.

### 3.4 Backend Tests (`backend/tests/test_explore.py` [NEW])
- Mock `ClipEngine.encode_text` to return deterministic orthogonal unit vectors for categories, insert test `photos` + `photo_embeddings` (including one `is_locked = TRUE` photo).
- Verify:
  1. `GET /api/explore` returns category counts & `cover_photo_ids` while excluding `is_locked = TRUE`.
  2. `GET /api/explore/{slug}` filters by `threshold`, `folder_id`, and supports `sort=relevance|date|size`.
  3. Unknown `slug` returns `404`.

---

## 4. Frontend Implementation Plan

### 4.1 Types & Service
- **`frontend/src/types/explore.ts` [NEW]:** `ExploreCategorySummary`, `ExploreSummaryResponse`, `ExploreCategoryDetailResponse`.
- **`frontend/src/lib/exploreService.ts` [NEW]:** `fetchExploreSummary({ folderId, fresh })` and `fetchExploreCategory({ slug, folderId, threshold, sort, order, limit, offset })` using `cacheRegistry.ts`.

### 4.2 Routes, Skeletons & Sidebar
- **`frontend/src/components/Sidebar.tsx`:** Add `{ href: "/explore", label: "Explore", icon: Compass }` right under **Gallery** or **Memories**.
- **`frontend/src/components/PageSkeletons.tsx`:** Add `ExploreListSkeleton` (4-column category card grid skeleton) and `ExploreDetailSkeleton` (header + filter bar + photo grid skeleton).
- **`frontend/src/app/explore/page.tsx` + `loading.tsx` [NEW]:** Parallel SSR preload (`getLibraryStats()` + `fetchExploreSummary()`) rendering `<ExploreClient />`.
- **`frontend/src/app/explore/[slug]/page.tsx` + `loading.tsx` [NEW]:** Parallel SSR preload (`getLibraryStats()` + `fetchExploreCategory(...)`) rendering `<ExploreDetailClient />` (matching `/memories/[id]` and `/albums/[id]` child-route skeleton isolation).

### 4.3 UI Components (`frontend/src/components/explore/`)
- **`ExploreClient.tsx` [NEW]:**
  - Header with title **"Explore Scenes & Things"**, indexed CLIP count pill (e.g., `17,605 searchable photos`), and Gallery-style **All Folders** searchable dropdown (`?folder=...`).
  - Responsive 3–4 column grid of **Category Cards**:
    - 2×2 **4-photo collage cover** (using `thumbnailUrl(id)` with subtle hover zoom).
    - Category icon badge + Title + Description + `X photos` pill.
    - Clicking a card navigates to `/explore/[slug]` (preserving `?folder=...` if active).
- **`ExploreDetailClient.tsx` [NEW]:**
  - Back button to `/explore`, category title & photo count.
  - Controls bar: **Match Strictness Slider** (`threshold`), **All Folders** dropdown, and **Sort** (`Best Match`, `Newest`, `Oldest`, `Largest`, `Smallest`) synced with URL params.
  - Reuses **`PhotoTimelineView`**, **`SelectionDock`** (Shift+click range select, Favorite, Add to Album, Hide, Download ZIP, Delete), and **`PhotoLightbox`**.

---

## 5. Verification Plan

1. **Backend:** `cd backend && .venv/bin/pytest tests/test_explore.py -v`
2. **Frontend Static Checks:** `cd frontend && npx tsc --noEmit && npm run lint && bun x knip`
3. **Browser E2E:**
   - Open `http://localhost:3002/explore` via Sidebar **Explore** → verify category cards render with 2×2 collage covers and counts.
   - Click **Weddings & Ceremonies** → verify `/explore/weddings` loads matching photos with `ExploreDetailSkeleton` on transition.
   - Adjust the **Match Strictness** slider, **Sort**, and **Folder** filter → verify URL params and grid update cleanly.
