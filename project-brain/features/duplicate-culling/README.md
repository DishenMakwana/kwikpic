---
name: duplicate-culling
description: Smart burst-shot and exact/near-duplicate photo grouping with deterministic quality scoring and automatic Best Shot selection for safe cleanup. Use when working on /culling, GET /api/culling/groups, POST /api/culling/rescan, or backend/app/services/culling.py.
status: Verified
routes: ["/culling"]
apis: ["GET /api/culling/groups", "POST /api/culling/rescan"]
tables: ["photos", "faces", "photo_embeddings"]
mvs: []
last_verified: "2026-12-29"
---

# Feature: Duplicate & Burst Culling (`duplicate-culling`)

## Scope & Boundaries

- **Use when** modifying burst detection, cross-folder exact SHA-256 duplicate detection, CLIP near-duplicate clustering, `score_photo_quality()`, `/culling`, `GET /api/culling/groups`, `POST /api/culling/rescan`, or `backend/app/services/culling.py`.
- **Do NOT use when** modifying library-wide aesthetic ranking (see `best-shots`) or bulk deletion implementation details (see `gallery-and-semantic-search`).

## A. Feature Overview & Page Docs

Duplicate & Burst Culling automatically detects redundant photos across three complementary passes — same-folder burst sequences, exact cross-folder file duplicates (size + dimensions + SHA-256), and cross-folder CLIP near-duplicates — merges them via bounded Union-Find (`max_group_size = 12`), and assigns a deterministic `quality_score` to every frame so the sharpest, frontal, favorite, highest-resolution photo is flagged `is_best: true` and all others are marked `recommended_delete: true`.

- Page Doc: [culling.md](../../pages/culling.md) — Route `/culling` (`frontend/src/app/culling/page.tsx`)

## B. Complete Functionality

- **Three Detection Modes (`mode`):**
  - `all`: runs bursts + exact duplicates + near-duplicates.
  - `bursts`: same-folder consecutive shots within `max_gap_seconds` (`5s` default, `1..60`).
  - `duplicates`: exact cross-folder SHA-256 duplicates + cross-folder CLIP near-duplicates.
- **Interactive Thresholds & Sorting:**
  - `min_similarity`: default `0.90` (API `0.80..0.99`, UI clamps `0.86..0.98`).
  - `dup_similarity`: optional override (`0.85..0.999`); defaults to `min(0.98, max(0.88, round(min_similarity + 0.03, 3)))`.
  - `sort`: `date` | `size` (reclaimable bytes); `order`: `desc` | `asc`.
  - `folder_id` filter; pagination (`PAGE_SIZE = 40`, API max `200`).
- **Summary Metrics:** Returns `total_groups`, `total_redundant_photos`, `reclaimable_bytes`, and `cross_folder_groups`.
- **Safe Cleanup:** Selected redundant shots are sent through `usePhotoActions` -> `POST /api/photos/bulk-delete` (`send2trash`, safely skipping offline external drives).
- **URL State Sync:** `CullingClient.tsx` syncs `mode`, `order`, `sort`, `match` (`toFixed(2)`), and `folder` via `window.history.replaceState`.

## C. Business Logic & Key Formulas

### 1. Deterministic Quality Score (`score_photo_quality`)
```text
score = 0.0
if is_favorite:
    score += 1000.0

if face_count > 0:
    score += min(max(max_blur_score, 0.0), 40.0) * 1.5
    score += max(0.0, 1.0 - min(max(min_yaw_ratio, 0.0), 1.0)) * 25.0
    score += min(max(max_eye_span_ratio, 0.0), 0.45) * 20.0
    score += min(max(avg_det_score, 0.0), 1.0) * 15.0

megapixels = (width * height) / 1_000_000.0
score += min(max(megapixels, 0.0), 24.0) * 0.5
size_mb = file_size / (1024.0 * 1024.0)
score += min(max(size_mb, 0.0), 50.0) * 0.05
return round(score, 2)
```
Group tie-breaker order: `(-quality_score, taken_ts ASC, photo_id ASC)`. Frame index `0` gets `is_best = True`, `recommended_delete = False`; all others sum into `reclaimable_bytes`.

### 2. Three Grouping Passes (`find_culling_groups`, `_UnionFind(n, max_group_size=12)`)
1. **Burst Pass (`mode in ("all", "bursts")`):** Groups candidates by `folder_id` (already sorted by `taken_at ASC`), scans up to `10` lookahead neighbors while `abs(gap) <= max_gap_seconds`:
   - Both have CLIP embeddings: union with kind `"burst"` if `np.dot(emb_i, emb_j) >= min_similarity`.
   - Missing embeddings: union with kind `"burst"` (`sim = 0.95`) if `gap <= min(2.0, max_gap_seconds)`.
2. **Exact Duplicate Pass (`mode in ("all", "duplicates")`):** Buckets by `(file_size, width, height)` where all are `> 0`. For buckets with `len >= 2`, computes streaming `SHA-256` (`1 MiB` chunks); if file is offline on disk, falls back to signature `meta:{lowercase_filename}:{round(taken_ts)}`. Unions matching signatures with kind `"duplicate"` (`sim = 1.0`).
3. **Near-Duplicate Pass (`mode in ("all", "duplicates")`):** Block-wise matrix multiply (`block_size = 512`) across upper triangle of all CLIP-embedded candidates; unions up to `8` matches per row where `sim >= dup_similarity` with kind `"duplicate"`.
4. **Group Kind Precedence:** `"duplicate"` if any edge in the component is `"duplicate"` OR the group spans `> 1` `folder_id`; otherwise `"burst"`. Post-filters components to match strict `mode` (`bursts` or `duplicates`).

## D. End-to-End Execution Flow

```mermaid
flowchart LR
    UI["Browser (/culling)"] --> SVC["cullingService.ts (1h TTL)"]
    SVC --> API["GET /api/culling/groups | POST /api/culling/rescan"]
    API --> DB1["db.get_culling_candidates(folder_id) [is_locked = FALSE]"]
    API --> DB2["db.load_all_photo_embeddings() (float16 RAM)"]
    DB1 --> G1["Pass 1: Same-Folder Bursts (gap<=5s, sim>=min_similarity)"]
    DB1 --> G2["Pass 2: Exact SHA-256 Duplicates (size+dims)"]
    DB2 --> G3["Pass 3: Cross-Folder CLIP Near-Dups (block=512)"]
    G1 --> UF["Bounded Union-Find (max_group_size=12)"]
    G2 --> UF
    G3 --> UF
    UF --> SC["score_photo_quality() -> is_best / recommended_delete"]
    SC --> OUT["CullingGroupsResponse"]
```

## E. Key Types & Interfaces

From `frontend/src/types/face-search.ts`:

```typescript
export interface CullingPhotoItem extends SearchMatch {
  folder_id: number;
  face_count: number;
  max_blur_score: number;
  avg_det_score: number;
  min_yaw_ratio: number;
  max_eye_span_ratio: number;
  quality_score: number;
  is_best: boolean;
  recommended_delete: boolean;
}

export interface CullingGroup {
  group_id: string;
  kind: "burst" | "duplicate";
  best_photo_id: number;
  reclaimable_bytes: number;
  photos: CullingPhotoItem[];
}

export interface CullingGroupsResponse {
  total_groups: number;
  total_redundant_photos: number;
  reclaimable_bytes: number;
  cross_folder_groups?: number;
  limit: number;
  offset: number;
  has_more: boolean;
  groups: CullingGroup[];
}
```

## F. Frontend & Backend Implementation

- **Route:** `frontend/src/app/culling/page.tsx` + `loading.tsx` — SSR `Promise.all([getLibraryStats(), getCullingGroups(...)])`.
- **Components:** `CullingClient.tsx`, `PhotoLightbox.tsx`, `ConfirmDeleteModal.tsx`, `hooks/usePhotoActions.ts`.
- **Frontend Service & Cache (`frontend/src/lib/cullingService.ts`):** `culling:data` / `culling:inFlight` (TTL `CACHE_TTLS.photosMs` = 1 hour, max `200`). Invalidated by `invalidateCullingCache()` when `api.ts` invalidates `all` or `photos`.
- **Backend Endpoints (`backend/app/main.py`):** `GET /api/culling/groups`, `POST /api/culling/rescan` (both delegate to `_compute_culling_payload`; **no** backend TTL cache — runs live on demand over cached RAM CLIP embeddings).
- **Backend Service & DB:** `app/services/culling.py` (`find_culling_groups`, `score_photo_quality`), `app/db.py` (`get_culling_candidates`, `load_all_photo_embeddings`).

## G. Database Structure & Materialized Views

KwikPic uses **`mvs: []` — no PostgreSQL Materialized Views**. Computation runs live over SQL-aggregated face metrics and RAM `float16` CLIP embeddings.

| Table | Key Columns & Constraints | Relevant Indexes |
| :--- | :--- | :--- |
| `photos` | `id SERIAL PK`, `folder_id FK`, `path`, `filename`, `width`, `height`, `file_size`, `taken_at`, `mtime`, `is_favorite`, `storage_type`, `is_locked BOOLEAN DEFAULT FALSE` | `idx_photos_folder_id`, `idx_photos_taken_at`, `idx_photos_is_locked` (partial) |
| `faces` | `photo_id FK`, `blur_score`, `det_score`, `yaw_ratio`, `eye_span_ratio` (subquery-aggregated per `photo_id`) | `idx_faces_photo_id` |
| `photo_embeddings` | `photo_id BIGINT PK FK -> photos`, `embedding BYTEA` | PK |

## H. Edge Cases, Guardrails & Verification

- **Locked Photos Guard:** `get_culling_candidates()` filters `p.is_locked = FALSE`.
- **Max Group Size:** `_UnionFind` enforces `max_group_size = 12` to prevent runaway transitive chaining across similar studio backdrops.
- **Offline Exact Duplicates:** When a file path is inaccessible on disk during SHA-256 hashing, falls back cleanly to `meta:{filename.lower()}:{round(taken_ts)}`.
- **Favorite Precedence:** `+1000.0` ensures a favorited frame is never auto-marked `recommended_delete` ahead of a non-favorited duplicate.
- **Verification Commands:**
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && bun x knip
  cd backend && uv run pytest -v tests/test_culling.py
  ```

## I. Source Code References

| File | Responsibility |
| :--- | :--- |
| `backend/app/services/culling.py` | 3-pass burst/exact/near-dup grouping, bounded Union-Find, `score_photo_quality()` |
| `backend/app/main.py` | `GET /api/culling/groups`, `POST /api/culling/rescan`, `_compute_culling_payload()` |
| `backend/app/db.py` | `get_culling_candidates()` with aggregated face metrics, `load_all_photo_embeddings()` |
| `frontend/src/app/culling/page.tsx` | SSR entrypoint for `/culling` |
| `frontend/src/components/CullingClient.tsx` | Group cards, mode/similarity/sort/folder controls, URL sync, `PAGE_SIZE = 40` |
| `frontend/src/lib/cullingService.ts` | `React.cache` + `getGlobalCache` (`1h` TTL) |
| `frontend/src/types/face-search.ts` | `CullingPhotoItem`, `CullingGroup`, `CullingGroupsResponse` |
