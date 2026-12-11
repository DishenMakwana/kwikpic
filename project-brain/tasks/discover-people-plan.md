# Implementation Plan: Option 2 — Unknown Face Auto-Clustering ("Discover People")

## Goal Description
Add **Discover People** to KwikPic (`/people` → **"Suggested People"** section + `/api/people/clusters`): an automated local-first face clustering engine that groups the **unassigned faces** in PostgreSQL (`kwikpic.faces`) into unnamed person clusters sorted by photo count, allowing the user to name & save wedding guests, friends, and family in **1 click** — without manually hunting through 18,864+ photos.

---

## Live Codebase & Data Research Findings
Audited against `kwikpic` PostgreSQL & `backend/.venv`:
- **Total indexed faces (`faces`):** `146,256`
- **Assigned faces (`person_photo_matches`):** `14,939`
- **Unassigned faces:** `131,317`
- **High-quality unassigned faces** (`det_score >= 0.72`, `blur_score >= 4.0`, `yaw_ratio <= 0.40`, `eye_span_ratio >= 0.24`): **`85,775`**
- **Available Python Math Stack (`backend/.venv`):** `numpy 2.5.5` and `scipy 1.18.1` are already installed (`scikit-learn` is not needed).
- **Existing Save Flow:** `POST /api/people` already accepts `face_id` + `name` + `threshold` and automatically precomputes `person_photo_matches` across all `146,256` faces.

> [!IMPORTANT]
> **Why `O(N^2)` All-Pairs Similarity Would Fail on `85,775` Faces:**
> Building an `85,775 × 85,775` similarity matrix requires ~`29 GB` RAM. Instead, **Two-Pass Greedy Centroid + Centroid-Merge Clustering** runs in `O(N × K)` (< 2 seconds, < 200 MB RAM) using pure vectorized NumPy.

---

## Architecture Overview

```mermaid
flowchart TD
    DB["PostgreSQL (faces + photos + people + person_photo_matches)"] --> Q["Load High-Quality Unassigned Faces (~85k, exclude dismissed & near-saved-people)"]
    Q --> P1["Pass 1: Greedy Centroid Clustering (cos sim >= 0.58, running L2 centroid)"]
    P1 --> P2["Pass 2: Merge Close Centroids (cos sim >= 0.65) + Rank by Distinct Photo Count"]
    P2 --> REP["Pick Best Representative Face (max blur_score + frontal yaw_ratio + det_score)"]
    REP --> UI["/people 'Suggested People' Cards (Name & Save / Preview Matches / Dismiss)"]
    UI -->|Save| SAVE["POST /api/people (face_id, name) -> Precomputes All Matches"]
    UI -->|Dismiss| DIS["POST /api/people/clusters/dismiss -> Marks cluster faces dismissed"]
```

---

## Proposed Changes

### 1. Database Schema & Queries (`backend/app/db.py`)

#### [MODIFY] [db.py](file:///Users/dishen/Downloads/kwikpic/backend/app/db.py)
- Add `is_cluster_dismissed BOOLEAN NOT NULL DEFAULT FALSE` column to `faces` (auto-migrated in `_init_schema` via `ALTER TABLE faces ADD COLUMN IF NOT EXISTS is_cluster_dismissed BOOLEAN NOT NULL DEFAULT FALSE`).
- Add `get_unassigned_quality_faces(min_det_score, min_size_px, min_blur_score, max_yaw_ratio, min_eye_span_ratio, folder_id=None)`:
  - Selects `f.id, f.photo_id, f.bbox_json, f.det_score, f.embedding, f.blur_score, f.yaw_ratio, f.eye_span_ratio, p.folder_id`
  - Filters:
    - `NOT EXISTS (SELECT 1 FROM person_photo_matches ppm WHERE ppm.face_id = f.id)`
    - `f.is_cluster_dismissed = FALSE`
    - `f.det_score >= min_det_score`
    - Quality gates (`blur_score`, `yaw_ratio`, `eye_span_ratio`, `bbox` size `>= min_size_px`)
- Add `load_saved_people_embeddings() -> np.ndarray` so faces within `0.50` cosine similarity of an already-saved person are excluded from Suggested People.
- Add `dismiss_cluster_faces(face_ids: list[int]) -> int` to mark `is_cluster_dismissed = TRUE` for unwanted stranger/crowd clusters.

---

### 2. Face Clustering Engine (`backend/app/services/face_clustering.py`) [NEW]

#### [NEW] [face_clustering.py](file:///Users/dishen/Downloads/kwikpic/backend/app/services/face_clustering.py)
- **`cluster_unknown_faces(...)`:**
  1. **Filter against saved people:** Exclude any unassigned face whose dot product with any saved person embedding is `>= 0.50`.
  2. **Pass 1 — Vectorized Greedy Centroid Clustering:**
     - Maintain a normalized centroid matrix `C (K × 512)` and member counts.
     - Process faces in batches (`batch_size = 512`): compute `batch_vecs @ C.T`; assign faces with `max_sim >= cluster_threshold` (default `0.58`) and update centroids incrementally (`new_c = normalize(c * n + vec)`). Remaining faces seed new clusters.
  3. **Pass 2 — Centroid Merge:**
     - Compute `C @ C.T` (`K × K`, tiny since `K ~ 1,000–3,000`) and union clusters with centroid similarity `>= merge_threshold` (default `0.65`).
  4. **Filter & Rank Clusters:**
     - Deduplicate `photo_id`s per cluster and keep clusters with `distinct_photos >= min_photos` (default `5`).
     - Score each face in a cluster by `blur_score + (1 - yaw_ratio) * 20 + det_score * 10` to pick `rep_face_id` (clearest frontal avatar) + up to 4 sample `face_ids`.
     - Sort clusters descending by `photo_count`.

---

### 3. FastAPI Endpoints (`backend/app/main.py`)

#### [MODIFY] [main.py](file:///Users/dishen/Downloads/kwikpic/backend/app/main.py)
- Add `GET /api/people/clusters?min_photos=5&similarity=0.58&folder_id=...&limit=30&offset=0`:
  - Returns `{ total_clusters, total_unassigned_faces, clusters: [{ cluster_id, rep_face_id, sample_face_ids, face_ids, photo_count, face_count }] }`.
  - Caches the most recent cluster list in memory (invalidated on `create_person`, `delete_person`, `dismiss_cluster_faces`, or `index`).
- Add `POST /api/people/clusters/dismiss`:
  - Body: `{ face_ids: list[int] }` → calls `db.dismiss_cluster_faces(face_ids)` and invalidates cluster cache.

---

### 4. Frontend Types, API & UI (`frontend/src/`)

#### [MODIFY] [face-search.ts](file:///Users/dishen/Downloads/kwikpic/frontend/src/types/face-search.ts) & [api.ts](file:///Users/dishen/Downloads/kwikpic/frontend/src/lib/api.ts)
- Add `FaceClusterItem` and `FaceClustersResponse` interfaces.
- Add `fetchFaceClusters({ minPhotos, similarity, folderId, limit, offset })` and `dismissFaceCluster(faceIds)`.

#### [MODIFY] [PeopleDirectoryClient.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/components/PeopleDirectoryClient.tsx)
- Add a **"Suggested People (Discover)"** section below (or tabbed alongside) Saved People:
  - Header with cluster count, `Min Photos` filter (`3+`, `5+`, `10+`), and `Refresh` button.
  - Each card shows the representative face crop (`/api/faces/{rep_face_id}/crop`) + mini 3-thumbnail preview strip of sample faces + `{photo_count} photos`.
  - Inline **Name & Save** input (`POST /api/people` with `face_id = rep_face_id`), **Preview Matches** link (`/?face_id={rep_face_id}`), and **Dismiss** (`X`) button.

---

## Verification Plan
1. **Backend (`backend/tests/test_face_clustering.py`):**
   - Verify two distinct people's faces cluster into 2 separate clusters with correct `rep_face_id` (sharpest frontal face).
   - Verify faces matching an already-saved person (`>= 0.50`) are excluded.
   - Verify `POST /api/people/clusters/dismiss` hides dismissed clusters.
   - Run `/Users/dishen/Downloads/kwikpic/backend/.venv/bin/pytest -v`.
2. **Frontend:** `npx tsc --noEmit`, `npm run lint`, and `bun x knip`.
3. **Live Library Benchmark:** Run `GET /api/people/clusters?min_photos=5` against your `85,775` high-quality unassigned faces and verify latency and top discovered wedding guest clusters.
