---
name: gallery-and-semantic-search
description: Paginated photo gallery (/photos), favorites view (/favorites), bulk favorite/ZIP/trash actions, and hybrid natural-language semantic + OCR/FTS search powered by Xenova/clip-vit-base-patch32 and PostgreSQL GIN full-text search. Use when working on /photos, /favorites, /api/photos*, /api/search/semantic*, clip_engine.py, clip_backfill.py, query_parser.py, or semantic_ranker.py.
status: Verified
routes: ["/photos", "/favorites"]
apis: ["GET /api/photos", "GET /api/photos/{photo_id}", "PATCH /api/photos/{photo_id}/favorite", "POST /api/photos/favorite", "POST /api/photos/download-zip", "POST /api/photos/export/preview", "POST /api/photos/export", "POST /api/photos/bulk-delete", "GET /api/search/semantic", "GET /api/search/semantic/status", "POST /api/search/semantic/backfill", "POST /api/search/semantic/cancel"]
tables: ["photos", "photo_embeddings", "photo_ocr", "people", "person_photo_matches", "synced_folders"]
mvs: []
last_verified: "2026-12-29"
---

# Feature: Gallery & Hybrid Semantic Search (`gallery-and-semantic-search`)

## Scope & Boundaries

- **Use when** modifying `/photos` or `/favorites`, pagination/sorting/filtering, favorite toggles, `POST /api/photos/download-zip`, `POST /api/photos/bulk-delete`, CLIP embedding generation/backfill (`/api/search/semantic/status`, `/backfill`, `/cancel`), natural-language query parsing (`query_parser.py`), or hybrid RRF ranking (`semantic_ranker.py`).
- **Do NOT use when** modifying face-upload search (see `face-search`), curated scene categories (see `explore-scenes`), aesthetic ranking (see `best-shots`), or OCR text extraction/utility classification (see `utilities-and-ocr`).

## A. Feature Overview & Page Docs

The Gallery & Semantic Search feature provides two core browsing routes sharing `SyncedPhotosView`: `/photos` (full library with hybrid natural-language search and CLIP backfill controls) and `/favorites` (`favoritesOnly: true`). Search transparently routes pure structured queries (people, folders, dates, times of day, cameras, favorites) through SQL pagination, while free-text visual queries combine local ONNX CLIP embeddings (`Xenova/clip-vit-base-patch32`) with PostgreSQL `photo_ocr` GIN full-text search, filename matching, and folder matching via Reciprocal Rank Fusion (RRF).

- Page Doc: [photos-gallery.md](../../pages/photos-gallery.md) — Route `/photos` (`frontend/src/app/photos/page.tsx`)
- Page Doc: [favorites.md](../../pages/favorites.md) — Route `/favorites` (`frontend/src/app/favorites/page.tsx`)

## B. Complete Functionality

- **Paginated Gallery & Favorites:** Loads `PAGE_SIZE = 200` items per page sorted by `date` (`taken_at`) or `size` (`file_size`), `asc`/`desc`, filtered by `folder`, `storage` (`internal` | `external`), and `favorites_only`.
- **Natural-Language Query Parsing (`query_parser.py`):** Extracts saved people names (longest-first), synced folder names (`len >= 3`, no `/` or `\`), favorite keywords (`favorite`, `favorites`, `favourite`, `favourites`, `starred`), relative dates (`this year`, `last year`, `this month`, `last month`), explicit `Month Year`/`Year`/`Month`, time-of-day windows (`early morning`, `morning`, `afternoon`, `evening`, `midnight`, `night`), camera keywords (`iphone`, `canon`, `sony`, `nikon`, `fujifilm`, `fuji`, `pixel`, `samsung`, `gopro`, `dji`, `leica`, `panasonic`), color-object pairs, and utility intent keywords (`wants_utility`).
- **Hybrid Semantic + OCR/FTS Search (`GET /api/search/semantic`):**
  - **Metadata-only mode** (`visual_query == ""`): executes fast SQL pagination via `db.get_photos_by_hybrid_filters()`.
  - **Semantic/Hybrid mode**: runs `db.get_ocr_and_filename_matches()` concurrently with `db.load_all_photo_embeddings_precentered()`, scores CLIP embeddings with prompt ensembling + multi-term blending + contrastive color reranking, applies adaptive cutoff, and merges ranked lists via `fuse_hybrid_scores()`.
- **Background CLIP Backfill:** Managed by `ClipBackfillService` using `/api/search/semantic/status`, `POST /api/search/semantic/backfill`, and `POST /api/search/semantic/cancel` (processes batches of `100`, invalidating CLIP RAM cache every `20` items). Prefers `thumbs/{id}.jpg` -> `previews/{id}.webp` -> original image path.
- **Bulk Favorite, ZIP Download & Safe Trash Delete:**
  - Single/bulk favorite toggles (`PATCH /api/photos/{id}/favorite`, `POST /api/photos/favorite`).
  - Bulk ZIP export (`POST /api/photos/download-zip`) builds a temp `ZIP_STORED` archive, falling back to JPEG-encoded `previews/{id}.webp` (`quality=92`) for offline external files and returning `X-KwikPic-Offline-Previews` header.
  - **Export Copies** (`ExportCopiesModal.tsx`, `POST /api/photos/export/preview`, `POST /api/photos/export`) runs alongside Download ZIP with presets (`original`, `high`, `balanced`, `small`, `custom`), resizing/quality controls, metadata policy (default `"preserve"`, plus `"strip_location"` and `"strip_all"`), case-insensitive unique filename allocation (`rename`/`skip` + optional suffix), and opt-in `2048px` offline preview fallback.
  - Bulk delete (`POST /api/photos/bulk-delete`) moves online files to OS Trash via `send2trash`, safely skips offline external files (`storage_type == "external"` and missing path), unlinks cached thumb/preview files, deletes DB rows, and invalidates caches.
- **URL State Sync:** Syncs `order`, `sort`, `folder`, `storage`, and debounced `q` (via `window.history.replaceState` on `/photos`).

## C. Business Logic & Key Formulas

### 1. CLIP Preprocessing & Prompt Ensemble (`clip_engine.py`, `semantic_ranker.py`)
- **Image Preprocessing (`_preprocess_pil`):** Shortest side resized to `224px` (`BICUBIC`), center-cropped to `224×224`, scaled `/ 255.0`, normalized with `_CLIP_MEAN = [0.48145466, 0.4578275, 0.40821073]` and `_CLIP_STD = [0.26862954, 0.26130258, 0.27577711]`, transposed to NCHW float32.
- **Text Tokenization:** `max_length = 77` padded/truncated with `<|endoftext|>` (`pad_id = 49407` fallback).
- **2-Template Prompt Ensemble (`encode_prompt_ensemble`):** Bounded LRU `OrderedDict` cache (`_PROMPT_CACHE_MAX = 128`, keyed by `(id(clip_engine), cleaned.lower())`):
  ```text
  if len(words) <= 5 and not lower.startswith("a photo"):
      vec = l2_normalize(0.45 * encode_text(cleaned) + 0.55 * encode_text(f"a photo of {cleaned}"))
  else:
      vec = l2_normalize(encode_text(cleaned))
  ```

### 2. Mean-Centering & Precentered Matrix Cache (`db.py`, `semantic_ranker.py`)
At load time (`load_all_photo_embeddings_with_mean`), float32 vectors are L2-normalized, stored in RAM as `float16` to halve memory footprint (`< 0.001` cosine delta), and pre-centered with `alpha = 0.25`:
```text
mean_vec      = l2_normalize(mean(normed_fp32, axis=0))
centered_fp32 = l2_normalize(normed_fp32 - 0.25 * mean_vec)
```
`compute_centered_scores(matrix, query_vec, mean_vec, alpha=0.25)` provides the same calculation for ad-hoc matrices.

### 3. Multi-Term Blending & Contrastive Color Reranking (`main.py`)
For `2 <= len(terms) <= 6` (stopwords removed, `len(w) > 1`):
```text
base_scores    = 0.55 * full_scores + 0.25 * mean(term_scores) + 0.20 * min(term_scores)
display_scores = 0.55 * raw_full_scores + 0.25 * mean(raw_term_scores) + 0.20 * min(raw_term_scores)
```
For each `(color, obj)` in `parsed.color_pairs` (when CLIP is available locally):
```text
pos_s   = matrix @ encode_text(f"a photo of a {color} {obj}")
neg_max = max(matrix @ encode_text(f"a photo of a {alt} {obj}") for alt in competing_colors_for(color))
mask   &= (pos_s + 0.002) >= neg_max
base_scores    += 0.30 * (pos_s - neg_max)
display_scores += 0.30 * (pos_s - neg_max)
```
Contrastive `mask` is applied only if at least one candidate survives `valid_mask & contrastive_mask`.

### 4. Adaptive Cutoff (`compute_adaptive_cutoff`)
Honors explicit `min_score` if provided; otherwise with `base_floor = settings.clip_default_threshold` (`0.18`):
```text
top        = max(scores[valid_mask])
gap_cutoff = max(base_floor, top - 0.045)
if len(valid) < 10:
    return gap_cutoff
z_cutoff   = mean(valid) + 2.2 * std(valid)
return max(base_floor, min(top, max(z_cutoff, gap_cutoff)))
```

### 5. Hybrid RRF Fusion & Rerank Adjustments (`fuse_hybrid_scores`)
Constants: `_RRF_K = 60.0`, `_SEMANTIC_RRF_WEIGHT = 1.0`, `_TEXT_RRF_WEIGHT = 1.35`, `_CLUTTER_CATEGORIES = {"screenshot", "document", "whatsapp"}`, `_BLURRY_SCORE_CUTOFF = 50.0`, `_CLUTTER_PENALTY = 0.0045`, `_BLUR_PENALTY = 0.0030`, `_FAVORITE_BOOST = 0.0018`.

```text
for rank, (pid, sem_score) in enumerate(semantic_ranked):
    fused[pid] += (1.0 / (60.0 + rank + 1.0)) + (0.015 * max(0.0, sem_score))
    source[pid] = "semantic"

for rank, row in enumerate(text_matches):
    boost = 1.35 / (60.0 + rank + 1.0)
    if row.fts_hit or row.ocr_ilike: boost += 0.004
    if row.filename_hit:             boost += 0.003
    if row.folder_hit:               boost += 0.0015
    fused[pid] += boost
    source[pid] = "hybrid" if pid already in semantic else ("ocr" | "filename" | "folder")

for pid, base_score in fused.items():
    if not wants_utility:
        if meta.utility_category in {"screenshot", "document", "whatsapp"}: score -= 0.0045
        if meta.overall_blur_score is not None and meta.overall_blur_score < 50.0: score -= 0.0030
    if meta.is_favorite: score += 0.0018
```
Results are rounded to `6` decimals and sorted descending; when a photo also has a CLIP similarity score, `p["similarity"]` displays the raw semantic score rounded to `4` decimals.

## D. End-to-End Execution Flow

```mermaid
flowchart LR
    Q["User Query on /photos"] --> P["parse_search_query()"]
    P -->|visual_query empty| SQL["db.get_photos_by_hybrid_filters()"]
    P -->|visual_query present| IDs["db.get_hybrid_candidate_photo_ids()"]
    IDs --> FTS["db.get_ocr_and_filename_matches() (GIN + ILIKE)"]
    IDs --> CLIP["db.load_all_photo_embeddings_precentered() (float16 RAM)"]
    CLIP --> ENS["encode_prompt_ensemble() (0.45 raw + 0.55 'a photo of ...', LRU 128)"]
    ENS --> CUT["Multi-term + Color Rerank + compute_adaptive_cutoff(z=2.2, gap=0.045)"]
    FTS --> RRF["fuse_hybrid_scores() (RRF k=60 + penalties/fav boost)"]
    CUT --> RRF
    RRF --> OUT["get_photos_by_ids_with_scores() -> SemanticSearchResponse"]
    SQL --> OUT
```

## E. Key Types & Interfaces

From `frontend/src/types/face-search.ts` and `frontend/src/types/cache.ts`:

```typescript
export interface AllPhotosResponse {
  photos: SearchMatch[];
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
}

interface AppliedSearchFilters {
  mode: "hybrid" | "metadata" | "semantic";
  people: string[];
  date_label: string | null;
  camera: string | null;
  visual_query: string | null;
}

export interface SemanticSearchResponse {
  query: string;
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
  embedded_photos: number;
  applied_filters?: AppliedSearchFilters;
  photos: SearchMatch[];
}

interface ClipBackfillProgress {
  status: "idle" | "running" | "completed" | "cancelled" | "error";
  processed: number;
  total: number;
  embedded_new: number;
  errors: number;
  message: string | null;
}

export interface ClipIndexStatus {
  total_photos: number;
  embedded_photos: number;
  pending_photos: number;
  model_id: string;
  provider: string;
  backfill: ClipBackfillProgress;
}

export interface PhotoQueryParams {
  limit?: number;
  offset?: number;
  order?: "asc" | "desc";
  sort?: "date" | "size";
  folderId?: number | null;
  favoritesOnly?: boolean;
  storageType?: "internal" | "external" | null;
}
```

> Note: The backend `GET /api/search/semantic` JSON payload also emits `applied_filters.folders`, `applied_filters.favorites_only`, `applied_filters.time_of_day`, and per-photo `match_source` (`semantic` | `hybrid` | `ocr` | `filename` | `folder`).

## F. Frontend & Backend Implementation

- **Routes:**
  - `frontend/src/app/photos/page.tsx` + `loading.tsx` — SSR `Promise.all([getLibraryStats(), getPhotosPage({ favoritesOnly: false, ... })])`.
  - `frontend/src/app/favorites/page.tsx` + `loading.tsx` — SSR `Promise.all([getLibraryStats(), getPhotosPage({ favoritesOnly: true, ... })])`.
- **Components & Hooks:** `SyncedPhotosView.tsx`, `PhotoTimelineView.tsx`, `PhotoLightbox.tsx`, `SelectionDock.tsx`, `ConfirmDeleteModal.tsx`, `AddToAlbumModal.tsx`, `hooks/usePhotoActions.ts`, `hooks/useRangeSelect.ts`.
- **Services & Caches:**
  - `frontend/src/lib/photosService.ts` — `getPhotosPage` wrapped in `React.cache(...)` + `getGlobalCache("photos:data" | "photos:inFlight", 300)`, TTL `CACHE_TTLS.photosMs` (`3_600_000ms` / 1 hour).
  - `frontend/src/lib/api.ts` — `invalidateCache("...", "photos")` clears client caches (`albums`, `bestShots`, `culling`, `explore`, `insights`, `memories`, `places`, `utilities`, `studio`) and calls `POST /api/cache/invalidate` (server route clears `photos`, `albums`, `memories`, `places`).
- **Backend Endpoints (`backend/app/main.py`):**
  - `GET /api/photos`, `GET /api/photos/{photo_id}`
  - `PATCH /api/photos/{photo_id}/favorite`, `POST /api/photos/favorite`
  - `POST /api/photos/download-zip` (NOT `bulk-download`)
  - `POST /api/photos/bulk-delete`
  - `GET /api/search/semantic` (`q` min 3 / max 300 chars, `limit` 1..500, `offset`, `min_score`, `folder_id`, `storage_type`)
  - `GET /api/search/semantic/status`, `POST /api/search/semantic/backfill`, `POST /api/search/semantic/cancel` (NOT `/api/clip/*`)
- **Backend Services:** `clip_engine.py` (`ClipEngine`), `clip_backfill.py` (`ClipBackfillService`), `query_parser.py` (`parse_search_query`, `competing_colors_for`), `semantic_ranker.py` (`encode_prompt_ensemble`, `compute_centered_scores`, `compute_adaptive_cutoff`, `fuse_hybrid_scores`).

## G. Database Structure & Materialized Views

KwikPic uses **`mvs: []` — no PostgreSQL Materialized Views**. Real acceleration uses in-RAM `float16` CLIP embedding matrices (`_clip_photo_ids_cache`, `_clip_matrix_cache`, `_clip_centered_matrix_cache`, `_clip_mean_vec_cache`), `_prompt_cache` (LRU 128), and the `idx_photo_ocr_fts` GIN index.

| Table | Key Columns & Constraints | Relevant Indexes |
| :--- | :--- | :--- |
| `photos` | `id SERIAL PK`, `folder_id FK`, `path UNIQUE`, `filename`, `taken_at TIMESTAMPTZ`, `file_size BIGINT`, `is_favorite BOOLEAN`, `is_locked BOOLEAN DEFAULT FALSE`, `storage_type TEXT`, `utility_category TEXT`, `overall_blur_score DOUBLE PRECISION` | `idx_photos_folder_id`, `idx_photos_taken_at`, `idx_photos_is_favorite` (partial), `idx_photos_storage_type`, `idx_photos_is_locked` (partial), `idx_photos_utility_category` (partial) |
| `photo_embeddings` | `photo_id BIGINT PK FK -> photos ON DELETE CASCADE`, `model_name TEXT DEFAULT 'Xenova/clip-vit-base-patch32'`, `embedding BYTEA` (512 float32), `created_at TIMESTAMPTZ` | PK |
| `photo_ocr` | `photo_id BIGINT PK FK -> photos ON DELETE CASCADE`, `extracted_text TEXT`, `confidence REAL`, `updated_at TIMESTAMPTZ` | `idx_photo_ocr_fts` (`GIN (to_tsvector('english', extracted_text))`) |
| `people` / `person_photo_matches` | Used by `_build_hybrid_where` `EXISTS` filter against `pe.default_threshold` (`0.55` fallback) | `idx_ppm_person_sim_photo`, `idx_ppm_photo_id` |
| `synced_folders` | `id SERIAL PK`, `display_name TEXT`, `folder_path TEXT` | `idx_synced_folders_last_synced` |

> Dominant color columns (`primary_color`, `dominant_colors`, `color_palette_hex`) and their GIN/btree indexes were dropped from `photos`.

## H. Edge Cases, Guardrails & Verification

- **Endpoint Names:** Never call `/api/photos/bulk-download` (use `POST /api/photos/download-zip`) or `/api/clip/*` (use `/api/search/semantic/status`, `/backfill`, `/cancel`).
- **Locked Photos Guard:** `list_photos()`, `get_photo_by_id()`, `_build_hybrid_where()`, `get_ocr_and_filename_matches()`, `get_rerank_metadata()`, and `get_photos_by_ids_with_scores()` all filter `is_locked = FALSE`.
- **Exact Punctuation for Codes/Filenames:** When no structured filters were stripped from `q`, `text_matches_task` receives the raw `cleaned` query so tokens like `"INV-94821"` or `"IMG_4821"` match punctuation accurately.
- **Query Length:** `GET /api/search/semantic` enforces `len(q.strip()) >= 3` (HTTP `400`/`422` otherwise).
- **Safe External Drive Deletion:** `POST /api/photos/bulk-delete` skips rows where `storage_type == "external"` and the file path is offline (`skipped_offline_count`), and moves online files to Trash via `send2trash`.
- **ZIP Offline Fallback:** `POST /api/photos/download-zip` encodes `previews/{id}.webp` as JPEG (`quality=92`) when an original file is offline.
- **Verification Commands:**
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && bun x knip
  cd backend && uv run pytest -v tests/test_semantic_relevance.py tests/test_semantic_search.py tests/test_size_sorting.py tests/test_api.py
  ```

## I. Source Code References

| File | Responsibility |
| :--- | :--- |
| `backend/app/services/clip_engine.py` | ONNX Runtime CLIP vision/text encoder (`Xenova/clip-vit-base-patch32`, CoreML/CPU) |
| `backend/app/services/clip_backfill.py` | Background batch embedding backfill (`batch=100`, cache flush every `20`) |
| `backend/app/services/query_parser.py` | Natural-language extraction of people, folders, dates, hours, cameras, colors, utility intent |
| `backend/app/services/semantic_ranker.py` | 2-template prompt ensemble (LRU 128), mean-centering helper, adaptive z-cutoff, RRF fusion & penalties |
| `backend/app/main.py` | `/api/photos*`, `POST /api/photos/download-zip`, `POST /api/photos/bulk-delete`, `/api/search/semantic*` |
| `backend/app/db.py` | `list_photos`, `load_all_photo_embeddings_precentered`, `_build_hybrid_where`, `get_ocr_and_filename_matches`, `get_rerank_metadata` |
| `frontend/src/app/photos/page.tsx` | SSR entrypoint for `/photos` |
| `frontend/src/app/favorites/page.tsx` | SSR entrypoint for `/favorites` |
| `frontend/src/components/SyncedPhotosView.tsx` | Shared gallery, favorites, hybrid search bar, URL sync, pagination (`PAGE_SIZE = 200`) |
| `frontend/src/lib/photosService.ts` | SSR/client `React.cache` + `getGlobalCache` service (`1h` TTL) |
| `frontend/src/hooks/usePhotoActions.ts` | Bulk selection, favorites, ZIP download, trash-safe delete |
| `frontend/src/types/face-search.ts` | `AllPhotosResponse`, `SemanticSearchResponse`, `ClipIndexStatus` |
| `frontend/src/types/cache.ts` | `PhotoQueryParams`, `CachedEntry`, `CacheInvalidationScope` |
