---
name: people-and-clustering
description: Saved people directory (/people), individual and group person timelines (/people/[id]) with exclusive solo/group filtering, multi-reference embeddings, and two-pass unknown-face clustering. Use when working on /people, /people/[id], /api/people*, /api/people/clusters*, or backend/app/services/face_clustering.py.
status: Verified
routes: ["/people", "/people/[id]"]
apis: ["GET /api/people", "POST /api/people", "POST /api/people/group", "GET /api/people/clusters", "POST /api/people/clusters/dismiss", "GET /api/people/{person_id}", "POST /api/people/{person_id}/recompute", "POST /api/people/{person_id}/references", "PATCH /api/people/{person_id}", "DELETE /api/people/{person_id}", "GET /api/people/{person_id}/avatar"]
tables: ["people", "person_references", "person_photo_matches", "person_members", "faces", "photos", "synced_folders"]
mvs: []
last_verified: "2026-12-29"
---

# Feature: People & Clustering (`people-and-clustering`)

## Scope & Boundaries

- **Use when** modifying `/people`, `/people/[id]`, saved people CRUD, multi-reference averaging, composite group people (`person_members`), exclusive `only` (`1|true`) solo/group filtering, match recomputation, or two-pass unknown-face clustering (`face_clustering.py`).
- **Do NOT use when** modifying ad-hoc reference upload search on `/` (see `face-search`) or semantic/OCR gallery filtering (see `gallery-and-semantic-search`).

## A. Feature Overview & Page Docs

People & Clustering lets users name recurring individuals (either from an uploaded photo, a `face_id` crop, or a discovered unknown-face cluster), combine multiple people into composite Groups (photos where **all** members co-appear), pin favorites, tune per-person similarity thresholds (`0.20..0.80`), add extra reference photos to sharpen recall, and browse SQL-paginated timelines with folder facets and exclusive solo/group filtering (`?only=1` / `only=true`).

- Page Doc: [people-directory.md](../../pages/people-directory.md) — Route `/people` (`frontend/src/app/people/(directory)/page.tsx`)
- Page Doc: [person-timeline.md](../../pages/person-timeline.md) — Route `/people/[id]` (`frontend/src/app/people/[id]/page.tsx`)

## B. Complete Functionality

- **People Directory (`/people`):** Lists all saved individuals and groups (`GET /api/people`) with photo counts, pin toggles, inline rename, delete, group creation (`POST /api/people/group`, minimum `2` members, composite avatar via `save_group_avatar`), and an unassigned-face Clusters discovery strip (`GET /api/people/clusters`).
- **Person & Group Timeline (`/people/[id]`):**
  - SQL-paginated timeline (`limit=100` default, max `1000`, `offset=0`) sorted by `taken_at` (`asc` | `desc`).
  - Folder facet chips (`db.get_person_folder_counts`) scoped by `threshold` and `only`.
  - **Exclusive Filter (`only`):** Query param `only=1` or `only=true` restricts individual timelines to solo photos (`p.face_count = 1`) and group timelines to photos containing **only** the group members (`p.face_count = len(member_ids)`).
  - **Threshold Tuning & Recompute:** Slider updates `default_threshold` (`0.20..0.80`); `POST /api/people/{id}/recompute` clears and rebuilds `person_photo_matches` (for groups, recomputes each member individually).
  - **Multi-Reference Enrichment:** `POST /api/people/{id}/references` appends an embedding to `person_references`, updates the person's mean vector, and rebuilds `person_photo_matches`. Rejected with HTTP `400` for groups.
- **Two-Pass Unknown-Face Clustering:** `GET /api/people/clusters` excludes faces already matched in `person_photo_matches`, dismissed faces (`is_cluster_dismissed = TRUE`), low-quality faces, and faces matching any saved person embedding (`>= 0.50`). Supports `POST /api/people/clusters/dismiss` to permanently hide unwanted clusters.

## C. Business Logic & Key Formulas

### 1. Group Co-Appearance & Exclusive Filter (`db.py`)
- **Group Matching (`member_ids` non-empty):**
  ```sql
  SELECT m.photo_id
  FROM person_photo_matches m
  JOIN photos p ON p.id = m.photo_id
  WHERE m.person_id = ANY(member_ids)
    AND m.similarity >= min_similarity
    AND p.is_locked = FALSE
    [AND p.folder_id = folder_id]
    [AND p.face_count = len(member_ids)]   -- when only_selected = TRUE
  GROUP BY m.photo_id
  HAVING COUNT(DISTINCT m.person_id) = len(member_ids)
  ```
- **Individual Matching (`member_ids` empty):**
  ```sql
  WHERE m.person_id = person_id
    AND m.similarity >= min_similarity
    AND p.is_locked = FALSE
    [AND p.folder_id = folder_id]
    [AND p.face_count = 1]                  -- when only_selected = TRUE
  ```

### 2. Recompute Single Person (`main.py`)
- Single-reference re-extraction: only when `reference_count <= 1`, pads the saved `320×320` avatar with gray `(128, 128, 128)` border (`max(size) // 2`) so SCRFD has spatial context, re-runs `face_engine.extract_faces()`, and updates `people.embedding` if a face is detected.
- Multi-reference people keep their averaged `person_references` embedding.
- Clears `person_photo_matches` for `person_id`, computes `face_engine.cosine_similarities(target_emb, matrix)`, and bulk upserts all hits with `sim >= effective_threshold`.

### 3. Two-Pass Vectorized Face Clustering (`face_clustering.py`)
Default parameters: `cluster_threshold = 0.58`, `merge_threshold = 0.65`, `saved_exclude_threshold = 0.50`, `min_photos = 5` (API allows `min_photos: 2..50`, `similarity: 0.45..0.80`).
Quality pre-filter in `db.get_unassigned_quality_faces()`: `p.is_locked = FALSE`, unassigned in `person_photo_matches`, `is_cluster_dismissed = FALSE`, `det_score >= 0.72`, `min(bbox_w, bbox_h) >= 64px`, `blur_score >= 4.0` (or NULL), `yaw_ratio <= 0.40` (or NULL), `eye_span_ratio >= 0.24` (or NULL).

1. **Saved-Person Exclusion:** Drop any face whose max dot product against all `people` + `person_references` embeddings is `>= 0.50` (evaluated in chunks of `2048`).
2. **Pass 1 — Greedy Centroid Assignment (`batch_size = 512`):**
   - Compare each face against normalized existing centroids (and any centroids created earlier inside the same batch).
   - If `max_sim >= cluster_threshold`, add to that cluster's running sum; otherwise spawn a new centroid.
   - Re-normalize centroids at the end of each dirty batch.
3. **Pass 2 — Union-Find Centroid Merge:**
   - Compute `c_sims = centroids_norm @ centroids_norm.T`.
   - Merge any pair `(r, c)` in the upper triangle with `c_sims[r, c] >= 0.65`.
4. **Filter & Representative Avatar Selection:**
   - Retain clusters with `len(distinct_photos) >= min_photos`.
   - Rank faces inside each cluster descending by:
     ```text
     avatar_score = min(blur_score, 40.0)
                  + max(0.0, 1.0 - yaw_ratio) * 20.0
                  + det_score * 10.0
     ```
   - `rep_face_id = scored[0].face_id`; `sample_face_ids` collects up to `7` faces from distinct photos (1 rep + 6 thumbnails).
   - Clusters sorted by `(-photo_count, -face_count, cluster_id)`.

## D. End-to-End Execution Flow

```mermaid
sequenceDiagram
    participant U as Browser (/people or /people/[id])
    participant S as peopleService.ts (1h TTL)
    participant A as FastAPI (main.py)
    participant FC as face_clustering.py
    participant DB as PostgreSQL

    U->>S: Load /people/[id]?order=desc&folder=2&only=1
    S->>A: GET /api/people/{id}?order=desc&folder_id=2&only=true
    par Parallel DB queries
        A->>DB: get_person(id, threshold)
        A->>DB: get_person_timeline_page(id, threshold, order, limit, offset, folder_id, only)
        A->>DB: get_person_folder_counts(id, threshold, only)
    end
    A-->>S: PersonTimelineResponse
    S-->>U: Paginated timeline + folder facets + exclusive toggle

    U->>A: GET /api/people/clusters?min_photos=5&similarity=0.58
    A->>A: Check cluster_cache[(min_photos, round(sim,2), folder_id)]
    alt Cache miss
        A->>DB: get_unassigned_quality_faces() + load_saved_people_embeddings()
        A->>FC: cluster_unknown_faces() [exclude >=0.50, greedy >=0.58, merge >=0.65]
        FC-->>A: FaceClusterItem[]
    end
    A-->>U: Paginated FaceClustersResponse
```

## E. Key Types & Interfaces

From `frontend/src/types/face-search.ts`:

```typescript
export interface Person {
  id: number;
  name: string;
  avatar_path: string | null;
  is_pinned: boolean;
  default_threshold: number;
  reference_count?: number;
  member_ids?: number[];
  photo_count: number;
  created_at: string;
  updated_at: string;
}

export interface PersonFolderCount {
  id: number;
  folder_path: string;
  display_name?: string | null;
  photo_count: number;
}

export interface PersonTimelineResponse {
  person: Person;
  threshold: number;
  order?: "asc" | "desc";
  total?: number;
  limit?: number;
  offset?: number;
  has_more?: boolean;
  folders?: PersonFolderCount[];
  matches: SearchMatch[];
}

export interface FaceClusterItem {
  cluster_id: string;
  rep_face_id: number;
  sample_face_ids: number[];
  face_ids: number[];
  photo_count: number;
  face_count: number;
}

export interface FaceClustersResponse {
  total_clusters: number;
  total_unassigned_faces: number;
  limit: number;
  offset: number;
  has_more: boolean;
  clusters: FaceClusterItem[];
}
```

## F. Frontend & Backend Implementation

- **Routes:**
  - `frontend/src/app/people/(directory)/page.tsx` + `loading.tsx` — SSR `Promise.all([getLibraryStats(), getPeopleList()])`.
  - `frontend/src/app/people/[id]/page.tsx` + `loading.tsx` — SSR parses `order`, `folder`, `only` (`"1"` or `"true"`), runs `Promise.all([getLibraryStats(), getPersonTimelineData(...)])`.
- **Components:** `PeopleDirectoryClient.tsx`, `PersonTimelineClient.tsx`, `PhotoLightbox.tsx`, `SelectionDock.tsx`, `ConfirmDeleteModal.tsx`.
- **Frontend Service & Cache (`frontend/src/lib/peopleService.ts`):**
  - `getPeopleList` (`people:data` / `people:inFlight`, TTL `CACHE_TTLS.peopleMs` = 1 hour).
  - `getPersonTimelineData` (`personTimeline:data` / `personTimeline:inFlight`, TTL `CACHE_TTLS.personTimelineMs` = 1 hour, max `200`; key includes `only ? "only" : "all"`).
- **Backend Endpoints (`backend/app/main.py`):** `/api/people`, `/api/people/group`, `/api/people/clusters`, `/api/people/clusters/dismiss`, `/api/people/{id}`, `/api/people/{id}/recompute`, `/api/people/{id}/references`, `/api/people/{id}/avatar` (`Cache-Control: public, max-age=0, must-revalidate`).
- **Backend Caches:** `cluster_cache` keyed by `(min_photos, round(similarity, 2), folder_id)`; invalidated on person create/delete, cluster dismiss, and `_invalidate_stats_cache()` (also clears `memories_cache`).

## G. Database Structure & Materialized Views

KwikPic uses **`mvs: []` — no PostgreSQL Materialized Views**. Precomputation uses the normalized `person_photo_matches` table plus RAM `cluster_cache`.

| Table | Key Columns & Constraints | Relevant Indexes |
| :--- | :--- | :--- |
| `people` | `id SERIAL PK`, `name TEXT`, `avatar_path TEXT`, `is_pinned BOOLEAN`, `default_threshold DOUBLE PRECISION DEFAULT 0.55`, `embedding BYTEA`, `created_at`, `updated_at` | PK |
| `person_references` | `id SERIAL PK`, `person_id FK -> people ON DELETE CASCADE`, `avatar_path TEXT`, `embedding BYTEA`, `created_at` | `idx_person_references_person_id` |
| `person_photo_matches` | `PRIMARY KEY (person_id, face_id)`, `photo_id FK -> photos ON DELETE CASCADE`, `similarity DOUBLE PRECISION`, `bbox_json TEXT` | `idx_ppm_person_sim_photo (person_id, similarity DESC, photo_id)`, `idx_ppm_photo_id`, `idx_ppm_face_id` |
| `person_members` | `PRIMARY KEY (group_person_id, member_person_id)`, both FK -> `people ON DELETE CASCADE` | PK |
| `faces` | `id SERIAL PK`, `photo_id FK`, `det_score`, `blur_score`, `yaw_ratio`, `eye_span_ratio`, `is_cluster_dismissed BOOLEAN DEFAULT FALSE`, `embedding BYTEA` | `idx_faces_photo_id` |

## H. Edge Cases, Guardrails & Verification

- **Locked Photos Guard:** `get_person_timeline_page()`, `get_person_folder_counts()`, and `get_unassigned_quality_faces()` all enforce `p.is_locked = FALSE`.
- **Group Reference Restriction:** `POST /api/people/{id}/references` rejects groups (`member_ids` non-empty) with HTTP `400`.
- **Group Minimum Members:** `POST /api/people/group` requires at least `2` unique valid member IDs.
- **Avatar Cache Header:** `GET /api/people/{id}/avatar` serves `must-revalidate` so updated avatars reflect immediately.
- **Verification Commands:**
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && bun x knip
  cd backend && uv run pytest -v tests/test_face_clustering.py tests/test_person_exclusive.py tests/test_api.py
  ```

## I. Source Code References

| File | Responsibility |
| :--- | :--- |
| `backend/app/services/face_clustering.py` | Two-pass vectorized greedy centroid + Union-Find merge clustering & avatar selection |
| `backend/app/main.py` | `/api/people*`, `/api/people/clusters*`, `cluster_cache`, `_recompute_single_person` |
| `backend/app/db.py` | `get_person_timeline_page`, `get_person_folder_counts`, `get_unassigned_quality_faces`, `dismiss_cluster_faces` |
| `frontend/src/app/people/(directory)/page.tsx` | SSR entrypoint for `/people` |
| `frontend/src/app/people/[id]/page.tsx` | SSR entrypoint for `/people/[id]` with `order`, `folder`, `only` params |
| `frontend/src/components/PeopleDirectoryClient.tsx` | Directory grid, clusters strip, create person/group flows |
| `frontend/src/components/PersonTimelineClient.tsx` | Timeline grid, threshold slider, exclusive toggle, folder chips, references |
| `frontend/src/lib/peopleService.ts` | `React.cache` + `getGlobalCache` for people list & timelines (`1h` TTL) |
| `frontend/src/types/face-search.ts` | `Person`, `PersonFolderCount`, `PersonTimelineResponse`, `FaceClusterItem`, `FaceClustersResponse` |
