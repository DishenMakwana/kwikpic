---
name: best-shots
description: Automated aesthetic photo ranking combining normalized CLIP aesthetic prompts, face detection quality, blur sharpness, resolution, and favorites into tier-filtered views (top10, top25, score75, all). Use when working on /best-shots, GET /api/best-shots, or backend/app/services/best_shots.py.
status: Verified
routes: ["/best-shots"]
apis: ["GET /api/best-shots"]
tables: ["photos", "faces", "photo_embeddings"]
mvs: []
last_verified: "2026-12-29"
---

# Feature: Best Shots (`best-shots`)

## Scope & Boundaries

- **Use when** modifying aesthetic scoring weights, positive/negative CLIP aesthetic prompts, focus modes (`all` | `people` | `scenic`), tier slicing (`top10` | `top25` | `score75` | `all`), `/best-shots`, `GET /api/best-shots`, or `backend/app/services/best_shots.py`.
- **Do NOT use when** modifying burst/duplicate group selection (see `duplicate-culling`), scene category classification (see `explore-scenes`), or utility/document/blurry detection (see `utilities-and-ocr`).

## A. Feature Overview & Page Docs

Best Shots surfaces the strongest photographs in the library or a selected folder by blending CLIP aesthetic contrast (positive vs. negative prompt vectors normalized across the candidate distribution's 5th–95th percentile) with objective signals: face detection confidence, patch-aware blur sharpness, megapixel resolution, and favorite status.

Utility photos (WhatsApp forwards, screenshots, documents, blurry captures) are always excluded at the API layer (`GET /api/best-shots` calls `db.get_best_shots_candidates(folder_id)` with its default `include_utilities=False`).

- Page Doc: [best-shots.md](../../pages/best-shots.md) — Route `/best-shots` (`frontend/src/app/best-shots/page.tsx`)

## B. Complete Functionality

- **Tier Filtering:**
  - `top10` (default): `max(1, ceil(scored_total / 10))` (`(scored_total + 9) // 10`).
  - `top25`: `max(1, ceil(scored_total / 4))` (`(scored_total + 3) // 4`).
  - `score75`: all candidates with `final_score >= 0.75`.
  - `all`: all scored candidates.
- **Focus Modes:**
  - `all`: both portraits and scenes.
  - `people`: `face_count > 0`.
  - `scenic`: `face_count == 0`.
- **Sorting & Pagination:** Supports `sort` (`score` | `date` | `size`), `order` (`desc` | `asc`), `limit` (`1..500`, UI `PAGE_SIZE = 120`), `offset`, and `fresh=true` to bypass the `300s` RAM cache.
- **Exact HTTP Parameters:** `folder_id`, `tier`, `focus`, `sort`, `order`, `limit`, `offset`, `fresh`. There is **NO** `include_utilities` HTTP parameter.
- **Exact URL Parameters (`/best-shots`):** `folder`, `tier`, `focus`, `sort`, `order`.
- **Tier Counts Summary:** Returns live counts for all four tiers (`tier_counts: { top10, top25, score75, all }`) alongside `scored_total` for tab badges.

## C. Business Logic & Key Formulas

### 1. Aesthetic Prompt Vectors (`get_aesthetic_vectors`)
Encodes and averages two positive prompts and two negative prompts into L2-normalized `(pos_vec, neg_vec)`, cached in `_aesthetic_vectors[id(clip_engine)]` and warmed at server startup if CLIP exists locally:
- **Positive:**
  - `"an award-winning sharp, well-composed, vibrant photograph with balanced lighting"`
  - `"a candid, expressive portrait or scenic travel photo with clear subject focus"`
- **Negative:**
  - `"a blurry, dark, underexposed, out-of-focus accidental snapshot"`
  - `"a cluttered screenshot, receipt, document, or plain blank image"`

### 2. Relative CLIP Aesthetic Score (`compute_best_shots`)
```text
raw_diff = (matched_mat @ pos_vec) - (matched_mat @ neg_vec)
p5       = np.percentile(raw_diff, 5)
p95      = np.percentile(raw_diff, 95)
span     = max(p95 - p5, 1e-4)
clip_sc  = np.clip((raw_diff - p5) / span, 0.0, 1.0)
```
Candidates missing a CLIP embedding receive fallback `clip_score = 0.45`.

### 3. Composite Final Score
```text
# Face bonus
if face_count > 0:
    face_bonus = 0.14 if max_face_score >= 0.72 else 0.06
    if face_count > 12:
        face_bonus *= 0.6
else:
    face_bonus = 0.04

# Blur adjustment (from photos.overall_blur_score)
if overall_blur_score is None: blur_adj = 0.0
elif overall_blur_score < 25.0: blur_adj = -0.18
elif overall_blur_score >= 85.0: blur_adj = 0.08
else: blur_adj = 0.02

# Resolution bonus
mp = (width * height) / 1_000_000.0
res_bonus = 0.06 if mp >= 8.0 else (0.02 if mp >= 2.0 else -0.05)

# Favorite bonus
fav_bonus = 0.05 if is_favorite else 0.0

final_score = clip(0.68 * clip_score + face_bonus + blur_adj + res_bonus + fav_bonus, 0.0, 0.9999)
```
Sorted by `(-score, -photo_id)` with score rounded to `4` decimals.

## D. End-to-End Execution Flow

```mermaid
flowchart LR
    UI["Browser (/best-shots)"] --> SVC["bestShotsService.ts (1h TTL)"]
    SVC --> API["GET /api/best-shots"]
    API --> CACHE["best_shots_cache (300s RAM TTL)"]
    CACHE -->|miss| DB1["db.load_all_photo_embeddings()"]
    CACHE -->|miss| DB2["db.get_best_shots_candidates(folder_id) [non-locked, non-utility]"]
    DB1 --> SC["compute_best_shots() (CLIP p5-p95 + face + blur + mp + fav)"]
    DB2 --> SC
    SC --> SLICE["Tier Slice (top10|top25|score75|all) + Sort + Page"]
    SLICE --> META["db.get_explore_photos_metadata(page_ids, folder_id)"]
    META --> RES["BestShotsResponse"]
```

## E. Key Types & Interfaces

From `frontend/src/types/best-shots.ts`:

```typescript
export type BestShotsTier = "top10" | "top25" | "score75" | "all";
export type BestShotsFocus = "all" | "people" | "scenic";
export type BestShotsSortField = "score" | "date" | "size";
export type BestShotsSortOrder = "asc" | "desc";

export interface BestShotsResponse {
  folder_id: number | null;
  tier: BestShotsTier;
  focus: BestShotsFocus;
  sort: BestShotsSortField;
  order: BestShotsSortOrder;
  total: number;
  scored_total: number;
  tier_counts: {
    top10: number;
    top25: number;
    score75: number;
    all: number;
  };
  limit: number;
  offset: number;
  has_more: boolean;
  photos: SearchMatch[];
}
```

## F. Frontend & Backend Implementation

- **Route:** `frontend/src/app/best-shots/page.tsx` + `loading.tsx` — SSR `Promise.all([getLibraryStats(), fetchBestShots(...)])`.
- **Components:** `components/best-shots/BestShotsClient.tsx`, `PhotoLightbox.tsx`, `SelectionDock.tsx`, `PageSkeletons.tsx` (`BestShotsSkeleton`).
- **Frontend Service & Cache (`frontend/src/lib/bestShotsService.ts`):** `bestShots:data` / `bestShots:inFlight` (TTL `CACHE_TTLS.photosMs` = 1 hour, max `300`), invalidated by `invalidateBestShotsCache()`.
- **Backend Endpoint (`backend/app/main.py`):** `GET /api/best-shots` with `best_shots_cache` (TTL `300.0s`, cleared by `_invalidate_stats_cache()`).
- **Backend Service & DB:** `app/services/best_shots.py` (`compute_best_shots`, `get_aesthetic_vectors`), `app/db.py` (`get_best_shots_candidates`, `get_explore_photos_metadata`, `load_all_photo_embeddings`).

## G. Database Structure & Materialized Views

KwikPic uses **`mvs: []` — no PostgreSQL Materialized Views**. Speed relies on RAM `float16` CLIP embeddings, cached `(pos_vec, neg_vec)` aesthetic vectors, and `best_shots_cache` (`300s` TTL).

| Table | Key Columns & Constraints | Relevant Indexes |
| :--- | :--- | :--- |
| `photos` | `id SERIAL PK`, `folder_id FK`, `width`, `height`, `file_size`, `face_count`, `overall_blur_score`, `utility_category`, `is_favorite`, `is_locked BOOLEAN DEFAULT FALSE`, `taken_at`, `mtime` | `idx_photos_folder_id`, `idx_photos_is_locked` (partial), `idx_photos_utility_category` (partial) |
| `faces` | `photo_id FK -> photos ON DELETE CASCADE`, `det_score DOUBLE PRECISION` (aggregated via `MAX(det_score)`) | `idx_faces_photo_id` |
| `photo_embeddings` | `photo_id BIGINT PK FK -> photos`, `embedding BYTEA` | PK |

> Note: `db.py` contains duplicate definitions of `get_best_shots_candidates`; Python binds the final definition (line 5082), which applies `p.is_locked = FALSE` and `(p.utility_category IS NULL OR p.utility_category = 'normal')` when `include_utilities=False`.

## H. Edge Cases, Guardrails & Verification

- **No `include_utilities` HTTP Param:** Although `db.get_best_shots_candidates` accepts an optional `include_utilities: bool = False` argument, `GET /api/best-shots` does **not** expose or forward it; utility clutter is always excluded.
- **Locked Photos Guard:** Both `get_best_shots_candidates()` and `get_explore_photos_metadata()` enforce `p.is_locked = FALSE`.
- **Missing Embeddings Fallback:** Unembedded photos remain rankable using fallback `clip_score = 0.45` plus face/blur/resolution/favorite bonuses.
- **Percentile Span Guard:** `span = max(p95 - p5, 1e-4)` prevents divide-by-zero when candidate scores are identical (e.g., single-photo folder).
- **Tier Floor:** For non-empty sets, `top10` and `top25` return at least `1` photo (`max(1, ...)`).
- **Verification Commands:**
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && bun x knip
  cd backend && uv run pytest -v tests/test_best_shots.py
  ```

## I. Source Code References

| File | Responsibility |
| :--- | :--- |
| `backend/app/services/best_shots.py` | Aesthetic prompt caching, p5–p95 CLIP normalization, composite score formula |
| `backend/app/main.py` | `GET /api/best-shots`, tier slicing, sorting, pagination, `best_shots_cache` (`300s`) |
| `backend/app/db.py` | `get_best_shots_candidates`, `load_all_photo_embeddings`, `get_explore_photos_metadata` |
| `frontend/src/app/best-shots/page.tsx` | SSR entrypoint for `/best-shots` |
| `frontend/src/components/best-shots/BestShotsClient.tsx` | Tier/focus/sort/folder UI, URL sync, `PAGE_SIZE = 120` |
| `frontend/src/lib/bestShotsService.ts` | Global TTL + in-flight cache service (`1h` TTL) |
| `frontend/src/types/best-shots.ts` | `BestShotsTier`, `BestShotsFocus`, `BestShotsResponse`, `BestShotsClientProps` |
