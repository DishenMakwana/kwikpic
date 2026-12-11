# Implementation Plan: Option 1 — AI Burst Culling & Near-Duplicate Cleaner (`/culling`)

## Goal Description
Add **Smart Cull** (`/culling`) to KwikPic: an automated local-first **burst-shot & near-duplicate detector** with **AI Best-Shot Selection**. Inspired by **Google Photos Photo Stacks**, **Aftershoot**, **Excire**, and **Mylio Photo DeDupe**, it solves wedding & multi-source clutter (e.g., `12,986` photos in `Wedding`, rapid bursts, and Takeout + local duplicates) using **zero new AI models** — reusing KwikPic's existing `photo_embeddings` (`512-D` CLIP), `faces` (`blur_score`, `yaw_ratio`, `eye_span_ratio`, `det_score`), `taken_at`, and `is_favorite`.

---

## Architecture Overview

```mermaid
flowchart TD
    DB["PostgreSQL (photos, faces, photo_embeddings)"] --> CAND["db.get_culling_candidates(folder_id)"]
    CAND --> B["Burst Clustering (same folder, Δtaken_at <= max_gap_s, CLIP sim >= min_sim)"]
    CAND --> D["Near-Duplicate Clustering (blockwise CLIP sim >= dup_sim across folders)"]
    B & D --> UF["Union-Find / Connected Components (group size >= 2)"]
    UF --> SCORE["Best-Shot Scorer (is_favorite + face blur_score + pose + det_score + resolution)"]
    SCORE --> API["GET /api/culling/groups (paginated + reclaimable_bytes)"]
    API --> UI["/culling (CullingClient.tsx + PhotoLightbox + ConfirmDeleteModal)"]
    UI --> DEL["POST /api/photos/bulk-delete (skips offline /Volumes/* safely)"]
```

---

## Key Engineering Details

### 1. Database Layer (`backend/app/db.py`)
Add `get_culling_candidates(self, folder_id: int | None = None) -> list[dict]`:
- Single SQL query joining `photos p` with `photo_embeddings pe` (optional `LEFT JOIN` so un-embedded photos can still be checked by timestamp/size if needed, though CLIP-embedded photos enable visual similarity) and an aggregated `faces` subquery:
  ```sql
  SELECT
      p.id AS photo_id,
      p.folder_id,
      p.path,
      p.filename,
      p.width,
      p.height,
      COALESCE(p.taken_at, to_timestamp(p.mtime)) AS taken_at,
      p.file_size,
      p.is_favorite,
      p.storage_type,
      COALESCE(fc.face_count, 0) AS face_count,
      COALESCE(fc.max_blur_score, 0.0) AS max_blur_score,
      COALESCE(fc.avg_det_score, 0.0) AS avg_det_score,
      COALESCE(fc.min_yaw_ratio, 1.0) AS min_yaw_ratio,
      COALESCE(fc.max_eye_span_ratio, 0.0) AS max_eye_span_ratio
  FROM photos p
  LEFT JOIN (
      SELECT
          photo_id,
          COUNT(*)::INTEGER AS face_count,
          COALESCE(MAX(blur_score), 0.0) AS max_blur_score,
          COALESCE(AVG(det_score), 0.0) AS avg_det_score,
          COALESCE(MIN(yaw_ratio), 1.0) AS min_yaw_ratio,
          COALESCE(MAX(eye_span_ratio), 0.0) AS max_eye_span_ratio
      FROM faces
      GROUP BY photo_id
  ) fc ON fc.photo_id = p.id
  ```
  - Filtered by `WHERE p.folder_id = %s` when `folder_id` is passed.
  - Ordered by `COALESCE(p.taken_at, to_timestamp(p.mtime)) ASC, p.id ASC`.

---

### 2. Culling & Quality Scoring Engine (`backend/app/services/culling.py`) [NEW]

1. **Clustering Modes (`mode: "all" | "bursts" | "duplicates"`):**
   - **Burst Detection (`_find_burst_edges`):**
     - Group candidates by `folder_id`, already sorted by `taken_at ASC`.
     - Slide a window over consecutive photos where `(taken_at[j] - taken_at[i]).total_seconds() <= max_gap_seconds` (default `5` seconds).
     - If both photos have CLIP embeddings in `photo_embeddings`, require cosine similarity `dot(vec_i, vec_j) >= min_similarity` (default `0.90`).
   - **Near-Duplicate Detection (`_find_duplicate_edges`):**
     - Using the RAM-cached normalized CLIP matrix (`N × 512`) restricted to candidate indices, perform chunked matrix multiplication (`block_size = 512`, `np.dot(block, mat.T)`) to find all pairs `(i, j)` with `i < j` and `sim >= dup_similarity` (default `0.96`).
     - Handles cross-folder duplicates (e.g., Google Photos + local folder) in `< 150 ms` for `18,864` photos.
   - **Connected Components (Union-Find):**
     - Merge burst & duplicate edges into disjoint groups of size `>= 2`.
     - Label each group `kind = "duplicate"` if max pairwise similarity `>= 0.96` (or cross-folder), else `kind = "burst"`.

2. **Best-Shot Scoring (`score_photo_quality(item: dict) -> float`):**
   - `favorite_bonus = 1000.0 if item["is_favorite"] else 0.0` (never recommend deleting a starred photo).
   - `face_quality`:
     - If `face_count > 0`:
       - Sharpness: `min(item["max_blur_score"], 40.0) * 1.5` (up to `+60`)
       - Frontal pose: `max(0.0, 1.0 - item["min_yaw_ratio"]) * 25.0` (up to `+25`)
       - Eye openness / span: `min(item["max_eye_span_ratio"], 0.45) * 20.0` (up to `+9`)
       - Detection confidence: `item["avg_det_score"] * 15.0` (up to `+15`)
   - `resolution_score`: `min((width * height) / 1_000_000.0, 24.0) * 0.5` (up to `+12`)
   - `size_tiebreaker`: `min(file_size / (1024 * 1024), 50.0) * 0.05`
   - Highest-scoring photo in the group gets `is_best = True`, `recommended_delete = False`; others get `is_best = False`, `recommended_delete = True`.
   - Compute `reclaimable_bytes = sum(p["file_size"] for g in groups for p in g["photos"] if p["recommended_delete"])`.

---

### 3. FastAPI Endpoint (`backend/app/main.py`)
Add `GET /api/culling/groups`:
- Query params:
  - `folder_id: int | None = None`
  - `mode: Literal["all", "bursts", "duplicates"] = "all"`
  - `min_similarity: float = Query(default=0.90, ge=0.80, le=0.99)`
  - `dup_similarity: float = Query(default=0.96, ge=0.90, le=0.999)`
  - `max_gap_seconds: int = Query(default=5, ge=1, le=60)`
  - `limit: int = Query(default=40, ge=1, le=200)`
  - `offset: int = Query(default=0, ge=0)`
- Returns:
  ```json
  {
    "total_groups": 142,
    "total_redundant_photos": 389,
    "reclaimable_bytes": 1842912304,
    "limit": 40,
    "offset": 0,
    "has_more": true,
    "groups": [
      {
        "group_id": "g-1",
        "kind": "burst",
        "best_photo_id": 1042,
        "reclaimable_bytes": 12450120,
        "photos": [ ...SearchMatch fields + quality_score, is_best, recommended_delete, face_count, max_blur_score ]
      }
    ]
  }
  ```
- Deletion reuses existing `POST /api/photos/bulk-delete` (which already deletes from disk + Postgres, skips offline `/Volumes/...` drives, and invalidates face & CLIP caches).

---

### 4. Frontend Types, API & Caching (`frontend/src/`)

#### [MODIFY] [face-search.ts](file:///Users/dishen/Downloads/kwikpic/frontend/src/types/face-search.ts)
- Add `CullingPhotoItem` (extends `SearchMatch` with `quality_score: number`, `is_best: boolean`, `recommended_delete: boolean`, `face_count: number`, `max_blur_score: number`).
- Add `CullingGroup` (`group_id`, `kind: "burst" | "duplicate"`, `best_photo_id`, `reclaimable_bytes`, `photos: CullingPhotoItem[]`).
- Add `CullingGroupsResponse` (`total_groups`, `total_redundant_photos`, `reclaimable_bytes`, `limit`, `offset`, `has_more`, `groups`).

#### [MODIFY] [components.ts](file:///Users/dishen/Downloads/kwikpic/frontend/src/types/components.ts)
- Add `CullingClientProps` (`initialStats?: LibraryStats | null`).

#### [MODIFY] [api.ts](file:///Users/dishen/Downloads/kwikpic/frontend/src/lib/api.ts)
- Add `fetchCullingGroups({ folderId, mode, minSimilarity, maxGapSeconds, limit, offset })` (and invalidate cache cleanly after `bulkDeletePhotos`).

---

### 5. Frontend UI (`frontend/src/app/culling/` & `frontend/src/components/`)

#### [MODIFY] [Sidebar.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/components/Sidebar.tsx)
- Add `{ href: "/culling", label: "Smart Cull", icon: Layers }` to `navItems`.

#### [NEW] [page.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/app/culling/page.tsx) & [loading.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/app/culling/loading.tsx)
- Server component (`force-dynamic`) fetching `getLibraryStats()` via `statsService.ts` and passing `initialStats` to `<CullingClient />`.

#### [NEW] [CullingClient.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/components/CullingClient.tsx)
- **Top Summary & Controls Card:**
  - Stats pills: `{total_groups} groups`, `{total_redundant_photos} redundant photos`, `{formatBytes(reclaimable_bytes)} reclaimable`.
  - Mode tabs: `All` | `Burst Shots` | `Near Duplicates`.
  - Searchable **`All Folders`** dropdown (matching Gallery/People Details UI).
  - Similarity sensitivity slider (`0.86` – `0.98`, default `0.90`).
  - Action buttons:
    - **Select All Non-Best** (selects every `recommended_delete` frame across loaded groups)
    - **Clear Selection**
    - **Delete Selected (`N`)** → opens `<ConfirmDeleteModal>` with exact space-reclaimed warning!
- **Group Comparison Cards:**
  - Header: `Burst Shot (4 photos)` or `Near Duplicate (2 photos)` + `Keep Best` quick action button on each group card.
  - Responsive grid (`grid-cols-2 sm:grid-cols-3 md:grid-cols-4`) of thumbnails (`/api/photos/{id}/thumbnail`):
    - Green **`Best Shot`** badge on the winner + quality score (`Score 84`).
    - Checkbox overlay to toggle selection for deletion (pre-checkable via `Select All Non-Best`).
    - Click image to open `<PhotoLightbox>` with all frames in that group for full-resolution `2048px` zoom comparison!
- **Infinite Scroll:** `IntersectionObserver` loads next `40` groups smoothly.

---

## Verification Plan

### Automated Tests
1. **Backend (`backend/tests/test_culling.py`):**
   - Test burst grouping (`taken_at` 2s apart + high similarity → grouped; 60s apart → separate).
   - Test near-duplicate grouping across folders (`sim >= 0.96`).
   - Test `score_photo_quality` (`is_favorite` wins; sharper `blur_score` + lower `yaw_ratio` wins over blurry/turned face).
   - Test `GET /api/culling/groups` filtering (`folder_id`, `mode`) & pagination.
   - Run `/Users/dishen/Downloads/kwikpic/backend/.venv/bin/pytest -v`.
2. **Frontend:**
   - `npx tsc --noEmit`
   - `npm run lint`
   - `bun x knip`

### Manual Verification
1. Restart `./dev.sh` and open **Smart Cull (`/culling`)**.
2. Filter to `Wedding` folder, verify burst groups mark the sharpest face as **`Best Shot`**, open a group in `PhotoLightbox` to compare, and test `Delete Selected` via `<ConfirmDeleteModal>`.
