# Implementation Plan: Next Major Feature for KwikPic

## Goal Description
Research leading AI photo managers (**Google Photos**, **Apple Photos**, **Immich**, **PhotoPrism**, **Mylio Photos**, **Excire**, and **Aftershoot**) to identify high-impact features **not yet implemented** in KwikPic, and design an in-depth local-first implementation plan.

### Already Implemented in KwikPic (Verified Excluded)
- Face Search (`/`) & Apple-style Lightbox Face Strip (`PhotoLightbox.tsx`)
- People & Group Timelines (`/people`, `/people/[id]`) with folder/threshold filters
- Gallery (`/photos`) & Favorites (`/favorites`) with bulk ZIP download & delete
- **Hybrid Gallery Search** (CLIP + People + Dates + Camera + Contrastive Color Reranking)
- Local Folder Sync + `2048px` Offline Smart Previews (`/library`)
- Multi-Account Google Photos Picker & Takeout Import (`/google-photos`)

---

## Researched Features Not Yet in KwikPic

| # | Feature | Inspired By | How It Works | Effort | Why It Fits KwikPic (`18,864` photos / `146k` faces) |
|---|---|---|---|---|---|
| **1** | **AI Burst Culling & Near-Duplicate Cleaner** *(Recommended)* | Google Photo Stacks, Aftershoot, Excire, Mylio Photo DeDupe | Groups exact duplicates & rapid wedding burst shots (`taken_at` + CLIP similarity `>= 0.94`), scores each frame on face sharpness (`blur_score`), pose (`yaw_ratio`), and image clarity, auto-picks the **Best Shot**, and lets you **Delete Rest** in 1 click | Medium | Uses existing `photo_embeddings` + `faces.blur_score` + `yaw_ratio` + `ConfirmDeleteModal` — **zero new AI models** needed! |
| **2** | **Unknown Face Auto-Clustering ("Discover People")** | Apple Photos, Immich, PhotoPrism | Clusters the `146,257` unnamed `512-D` face embeddings (`scikit-learn` / cosine graph) into `"Suggested People"` cards sorted by photo count so you can name wedding guests & family in 1 click | Medium | `faces` already stores `embedding`, `det_score`, `blur_score`, `yaw_ratio` |
| **3** | **Interactive GPS Map Explorer ("Places")** | Apple Photos Places, Immich Map, PhotoPrism | Plots photos with `gps_latitude` / `gps_longitude` onto an interactive dark-mode clustered map (MapLibre / Leaflet) with click-to-filter timeline | Low–Med | GPS columns are already extracted & stored in `kwikpic.photos` |
| **4** | **Memories & Event Highlights** | Google Photos Memories, Immich Memories | Auto-curates `"On This Day"` + top-scored wedding/trip highlight reels (high `blur_score` + `face_count` + `is_favorite`) | Low | Uses existing `taken_at`, `faces`, and `is_favorite` |

---

## Open Questions

> [!IMPORTANT]
> Which feature would you like to implement?
> - **Option 1 (Recommended):** **AI Burst Culling & Near-Duplicate Cleaner** — clean up wedding burst shots & duplicates, auto-pick the sharpest frame.
> - **Option 2:** **Unknown Face Auto-Clustering ("Discover People")** — auto-group unnamed faces from your `146k` indexed faces.
> - **Option 3:** **Interactive GPS Map Explorer ("Places")** — browse photos on a world/city map.
> - **Option 4:** **Memories & Event Highlights** — `"On This Day"` & best-shot reels.

---

## Proposed Changes (Detailed Design for Option 1: AI Burst Culling & Duplicate Cleaner)

### Architecture Flow

```mermaid
flowchart LR
    DB["PostgreSQL (photos, faces, photo_embeddings)"] --> DET["Culling Engine (culling.py)"]
    DET --> G1["Exact Hash / Near-Identical Groups"]
    DET --> G2["Burst Groups (taken_at <= 5s & CLIP sim >= 0.92)"]
    G1 & G2 --> SCORE["Quality Scorer (face blur_score + yaw_ratio + det_score + is_favorite)"]
    SCORE --> BEST["Auto-Pick Best Shot + Mark Rest as Cullable"]
    BEST --> UI["/culling Page: Side-by-Side Group Review + Keep Best / Delete Selected"]
```

### 1. Backend Culling Engine (`backend/app/services/culling.py`)

#### [NEW] [culling.py](file:///Users/dishen/Downloads/kwikpic/backend/app/services/culling.py)
- **Fast Grouping (`find_duplicate_and_burst_groups`):**
  1. Load `(photo_id, folder_id, taken_at, file_size, is_favorite, width, height)` + `photo_embeddings` matrix (`N × 512`) + per-photo face quality summary (`MAX(blur_score)`, `AVG(det_score)`, `MIN(yaw_ratio)`, `face_count`).
  2. **Burst & Near-Duplicate Clustering:**
     - Sort photos by `taken_at` within the same `folder_id` (or across all folders for near-identical CLIP similarity `>= 0.96`).
     - Group consecutive photos taken within `max_gap_seconds` (default `5s`) whose CLIP cosine similarity `>= min_similarity` (default `0.90`).
     - Also detect **cross-folder near-duplicates** via vectorized blockwise matrix dot product (`sim >= 0.96`, catching re-exported or Takeout + local copies).
  3. **Best-Shot Scoring (`score_photo_quality`):**
     - Combine:
       - `is_favorite` bonus (`+1000` so user-starred photos are always kept)
       - Face sharpness (`blur_score`, normalized) + frontal pose (`1 - yaw_ratio`) + `det_score`
       - Resolution (`width * height`) and file size tie-breaker
     - Mark the highest-scoring photo in each group as `is_best = True` and the rest as `is_best = False` (`recommended_delete = True`), returning total reclaimable bytes!

---

### 2. Backend API Endpoints (`backend/app/main.py`, `backend/app/db.py`)

#### [MODIFY] [db.py](file:///Users/dishen/Downloads/kwikpic/backend/app/db.py)
- Add `get_culling_candidates(folder_id: int | None = None)` returning photo metadata + aggregated face quality metrics (`face_count`, `best_blur_score`, `best_yaw_ratio`, `avg_det_score`) in a single fast SQL join.

#### [MODIFY] [main.py](file:///Users/dishen/Downloads/kwikpic/backend/app/main.py)
- Add:
  - `GET /api/culling/groups?folder_id=...&mode=all|bursts|duplicates&min_similarity=0.90&max_gap_seconds=5&limit=50&offset=0`
    - Returns `{ total_groups, total_duplicate_photos, reclaimable_bytes, groups: [{ group_id, kind, best_photo_id, photos: [...] }] }`.
  - Reuse existing `POST /api/photos/bulk-delete` (or `delete_photos_by_ids`) for deleting culled/unwanted copies safely.

---

### 3. Frontend UI (`frontend/src/`)

#### [MODIFY] [Sidebar.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/components/Sidebar.tsx)
- Add **`Smart Cull`** (`/culling`, `Layers` or `Sparkles` icon) to `navItems`.

#### [NEW] [page.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/app/culling/page.tsx) & [CullingClient.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/components/CullingClient.tsx)
- **Header Summary Bar:** Total groups found, total redundant photos, and **Estimated Space Reclaimable (GB/MB)**.
- **Controls:**
  - Filter tabs: `All Groups` | `Burst Shots` | `Near Duplicates`
  - `All Folders` dropdown (reusing Gallery's folder selector pattern)
  - Sensitivity slider (`Similarity 0.86–0.98`)
  - **"Auto-Select Non-Best"** + **"Delete Selected"** (opens `<ConfirmDeleteModal>` before deleting!)
- **Group Cards:**
  - Side-by-side comparison grid showing each frame in the burst/duplicate group, with a green **`Best Shot`** badge + sharpness/face score on the winner, click-to-zoom in `<PhotoLightbox>`, and checkboxes to toggle which frames to keep or delete.

#### [MODIFY] [face-search.ts](file:///Users/dishen/Downloads/kwikpic/frontend/src/types/face-search.ts), [components.ts](file:///Users/dishen/Downloads/kwikpic/frontend/src/types/components.ts), [api.ts](file:///Users/dishen/Downloads/kwikpic/frontend/src/lib/api.ts)
- Centralize `CullingGroup`, `CullingPhotoItem`, `CullingGroupsResponse`, and `CullingClientProps` in `src/types/`, and add `fetchCullingGroups(...)` to `src/lib/api.ts`.

---

## Verification Plan

### Automated Tests
- **Backend (`backend/tests/test_culling.py`):**
  - Verify burst grouping (`taken_at <= 5s` + high similarity) vs unrelated photos.
  - Verify `score_photo_quality` prefers `is_favorite`, sharper `blur_score`, and frontal `yaw_ratio`.
  - Verify `GET /api/culling/groups` pagination and `folder_id` filtering.
  - Run `/Users/dishen/Downloads/kwikpic/backend/.venv/bin/pytest -v`.
- **Frontend:** `npx tsc --noEmit`, `npm run lint`, and `bun x knip`.

### Manual Verification
1. Open **Smart Cull (`/culling`)** and filter to the `Wedding` folder.
2. Confirm burst groups show the sharpest/best-posed frame marked **`Best Shot`**, inspect side-by-side in `PhotoLightbox`, and verify `<ConfirmDeleteModal>` triggers cleanly on delete.
