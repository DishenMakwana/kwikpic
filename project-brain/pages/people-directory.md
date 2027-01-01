# Page: People Directory (`/people`)

## 1. Route, Entrypoint & Implemented Features

- **Route:** `/people`
- **Page File:** `frontend/src/app/people/(directory)/page.tsx` (`export const dynamic = "force-dynamic"`)
- **Loading Skeleton:** `frontend/src/app/people/(directory)/loading.tsx` -> `<PeopleDirectorySkeleton />`
- **Owning Feature Doc:** [`project-brain/features/people-and-clustering/README.md`](../features/people-and-clustering/README.md)
- **URL Search Params:** None read on `/people`.
- **Implemented Features:**
  - Responsive grid (`2/3/4/5` cols) of saved **People & Groups** showing square face avatars (`GET /api/people/{id}/avatar?v={updated_at}`), name, and precomputed `photo_count`, linking to `/people/{id}`.
  - Hover/always-on **Pin** button (`PATCH /api/people/{id}`), client re-sorting pinned-first -> `photo_count` desc -> alphabetical `name`.
  - Inline **Rename** input (`Enter` saves, `Escape` cancels) and **Delete Person** confirmation modal (`ConfirmDeleteModal`, deletes `person_photo_matches` rows without touching original files on disk).
  - **New Group** modal (shown when `>= 2` non-group saved people exist) creating an intersection group (`POST /api/people/group`) whose timeline shows photos containing **all** selected members together.
  - **Suggested People (Discover Clusters)** panel powered by `GET /api/people/clusters`:
    - Displays auto-clustered unnamed faces with representative avatar, up to 6 sample face thumbnails, `photo_count`, and `face_count`.
    - Minimum cluster size toggle: **3+**, **5+** (default), **10+ photos**.
    - **Refresh** button (`refresh=true` bypasses backend `cluster_cache`).
    - **Preview matches** link jumping to `/?face_id={cluster.rep_face_id}`.
    - One-click **Name & Save** (`POST /api/people` with `face_id=cluster.rep_face_id`, `threshold=0.55`).
    - **Dismiss** button (`POST /api/people/clusters/dismiss` marking `faces.is_cluster_dismissed = TRUE`).
  - **Add from Face Search** CTA linking to `/`.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
    SSR["people/(directory)/page.tsx (Promise.all)"] --> SS["statsService.getLibraryStats()"]
    SSR --> PS["peopleService.getPeopleList()"]
    PS --> API1["GET /api/people"]
    API1 --> DB1["db.list_people() (people, person_members, person_photo_matches)"]
    SSR --> UI["PeopleDirectoryClient"]

    UI -->|useEffect on mount| API2["GET /api/people/clusters?min_photos=5&limit=20&offset=0"]
    API2 --> CC["RAM cluster_cache (key: min_photos, sim, folder_id)"]
    CC -->|miss / refresh| DB2["db.get_unassigned_quality_faces() + load_saved_people_embeddings()"]
    DB2 --> CL["face_clustering.cluster_unknown_faces()"]
    CL --> API2
    API2 --> UI

    UI -->|Save cluster| SAVE["POST /api/people (face_id)"]
    SAVE --> INV["_invalidate_cluster_cache() + invalidateCache('people:')"]
    UI -->|Dismiss cluster| DIS["POST /api/people/clusters/dismiss"]
    DIS --> INV
```

---

## 3. Function-by-Function Deep Walkthroughs

### `PeoplePage()` (`frontend/src/app/people/(directory)/page.tsx`)
- **Logic:** Runs `Promise.all([getLibraryStats().catch(() => null), getPeopleList().catch(() => null)])` and renders `<PeopleDirectoryClient>`. (Face clusters load non-blockingly client-side so saved people render immediately.)

### `db.get_unassigned_quality_faces(...)` (`backend/app/db.py`)
- **Quality Gates (configured in `backend/app/config.py`):**

| Filter Parameter | Config Default | SQL / Python Condition |
| :--- | :--- | :--- |
| `min_det_score` | `0.72` | `f.det_score >= 0.72` |
| `min_size_px` | `64` | `min(bbox_w, bbox_h) >= 64` (checked in Python) |
| `min_blur_score` | `4.0` | `f.blur_score IS NULL OR f.blur_score >= 4.0` |
| `max_yaw_ratio` | `0.40` | `f.yaw_ratio IS NULL OR f.yaw_ratio <= 0.40` |
| `min_eye_span_ratio` | `0.24` | `f.eye_span_ratio IS NULL OR f.eye_span_ratio >= 0.24` |

- Also excludes locked photos (`p.is_locked = FALSE`), already-matched faces (`NOT EXISTS (SELECT 1 FROM person_photo_matches ppm WHERE ppm.face_id = f.id)`), and dismissed faces (`f.is_cluster_dismissed = FALSE`).

### `cluster_unknown_faces(...)` (`backend/app/services/face_clustering.py`)
- **Input Variables:** `records`, `embeddings (N, 512)`, `saved_people_embeddings`, `cluster_threshold=0.58`, `merge_threshold=0.65`, `saved_exclude_threshold=0.50`, `min_photos=5`.
- **Step-by-Step Two-Pass Algorithm:**
  1. **Exclude Saved People:** In chunks of `2048`, computes `sims = embeddings[s:e] @ saved_people_embeddings.T`. Drops any face with `max_sim >= 0.50`.
  2. **Pass 1 — Greedy Centroid Clustering (`O(N * K)`):** Processes batches of `512` faces against normalized centroids. Assigns a face to the highest-similarity centroid if `sim >= cluster_threshold` (`0.58`), also checking newly spawned centroids from earlier in the same batch; otherwise creates a new centroid. Sums vectors and re-normalizes centroids at end of batch.
  3. **Pass 2 — Union-Find Centroid Merge:** Computes upper-triangular `c_sims = centroids_norm @ centroids_norm.T` and unions any two centroids with `sim >= merge_threshold` (`0.65`).
  4. **Filter & Representative Selection:** Keeps clusters with `len(distinct_photos) >= min_photos`. Ranks member faces for sharpest frontal avatar quality:
     $$\text{avatar\_score} = \min(\text{blur\_score},\ 40.0) + \max(0.0,\ 1.0 - \text{yaw\_ratio}) \cdot 20.0 + \text{det\_score} \cdot 10.0$$
     Picks top face as `rep_face_id` and up to `7` distinct-photo faces (`1` rep + `6` sample thumbnails) as `sample_face_ids`.
  5. Sorts clusters by `(-photo_count, -face_count, cluster_id)`.

### `create_person` / `create_group_person` (`backend/app/main.py`)
- **`POST /api/people`:** Clamps threshold `[0.20, 0.80]`. When called from Suggested People (`face_id`), copies `face_crops/{face_id}.jpg` to `people/{person_id}.jpg`, inserts `people`, runs vectorized cosine similarity across `db.load_all_face_records()`, bulk-upserts `person_photo_matches` rows `>= clamped_threshold`, and calls `_invalidate_cluster_cache()`.
- **`POST /api/people/group`:** Requires `>= 2` distinct member IDs, writes composite group avatar via `save_group_avatar`, persists `people` + `person_members` rows.

---

## 4. UI-to-Code Lineage Matrix

| UI Element / Card / Control | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Saved People grid cards | `PeopleDirectoryClient.tsx` | `people[]` (`id`, `name`, `photo_count`, `is_pinned`, `updated_at`) | `db.list_people()` | `GET /api/people`, `GET /api/people/{id}/avatar` |
| Pin / Rename / Delete controls | `PeopleDirectoryClient.tsx` | `is_pinned`, `name` | `togglePersonPin`, `renamePerson`, `deletePerson` | `PATCH/DELETE /api/people/{id}` |
| New Group modal | `PeopleDirectoryClient.tsx` | `groupName`, `selectedMemberIds` | `createGroupPerson()` | `POST /api/people/group` |
| Suggested People cluster cards | `PeopleDirectoryClient.tsx` | `clusters[]` (`rep_face_id`, `sample_face_ids`, `photo_count`, `face_count`) | `cluster_unknown_faces()` | `GET /api/people/clusters`, `GET /api/faces/{id}/crop` |
| Min photos pills (`3+`/`5+`/`10+`) | `PeopleDirectoryClient.tsx` | `minClusterPhotos` | `loadClusters(false)` | `GET /api/people/clusters?min_photos=...` |
| Preview matches link | `PeopleDirectoryClient.tsx` | `cluster.rep_face_id` | `<Link href="/?face_id=...">` | Navigates to `/` |
| Save cluster form | `PeopleDirectoryClient.tsx` | `clusterNames[cluster_id]` | `handleSaveCluster()` -> `createPerson()` | `POST /api/people` |
| Dismiss cluster button | `PeopleDirectoryClient.tsx` | `cluster.face_ids` | `handleDismissCluster()` | `POST /api/people/clusters/dismiss` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** None on `/people`.
- **`getGlobalCache` Buckets (`peopleService.ts`):**
  - `people:data`, `people:inFlight` (`BoundedMap`, max `200`, TTL `CACHE_TTLS.peopleMs` = 1h; wrapped in `React.cache`).
  - `stats:data`, `stats:inFlight`, `stats:bgRefresh` (max `200`, TTL `3s` scanning / `1h` idle).
  - `api.ts` `memoryCache` + `sessionStorage` prefix `kwikpic_cache:people:*`.
- **Backend RAM Caches:**
  - `cluster_cache` keyed by `(min_photos, round(similarity, 2), folder_id)` (no time TTL — explicitly cleared by `_invalidate_cluster_cache()` on person save, cluster dismiss, or `_invalidate_stats_cache()`).
- **`invalidateCache` Triggers:**
  - Creating/renaming/pinning/deleting a person or creating a group calls `invalidateCache("people:", "people")` (`clearPeopleCache` + `invalidatePlacesCache`).
  - Cluster dismiss calls backend `_invalidate_cluster_cache()`.
- **PostgreSQL Materialized Views:** **None.** KwikPic has **no** PostgreSQL Materialized Views (`mvs: []`). `person_photo_matches` is a standard precomputed relational table indexed by `idx_ppm_person_sim_photo`.

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT** delete original files when deleting a person (`DELETE /api/people/{id}` removes DB rows & avatar only).
- **Do NOT** allow selecting group entities as members inside the New Group modal (filter `!p.member_ids || p.member_ids.length === 0`).
- **Do NOT** block SSR on `GET /api/people/clusters` — clustering runs over unassigned embeddings and is intentionally fetched client-side after saved people render.
- **Do NOT** bypass `saved_exclude_threshold = 0.50` in `cluster_unknown_faces` or already-named people will reappear as suggested clusters.
- **Do NOT** drop `f.is_cluster_dismissed = FALSE` or `p.is_locked = FALSE` in `get_unassigned_quality_faces`.

---

## 7. Extension Playbook & Source References

**Adding a folder filter to Suggested People on `/people`:**
1. Pass `folderId` from `PeopleDirectoryClient.tsx` to `fetchFaceClusters({ folderId, ... })` (backend `GET /api/people/clusters` already accepts `folder_id`).
2. Add optional URL param `folder` if persistence is desired.
3. Verify:
   ```bash
   cd frontend && npx tsc --noEmit && npm run lint && bun x knip
   cd ../backend && uv run pytest -v
   ```

| File | Responsibility |
| :--- | :--- |
| `frontend/src/app/people/(directory)/page.tsx` | SSR entrypoint calling `getLibraryStats` + `getPeopleList` |
| `frontend/src/app/people/(directory)/loading.tsx` | Route skeleton (`PeopleDirectorySkeleton`) |
| `frontend/src/components/PeopleDirectoryClient.tsx` | Saved people grid, group modal, Suggested People discovery panel |
| `frontend/src/lib/peopleService.ts` | `getPeopleList` (`React.cache` + `people:data`, 1h TTL) |
| `frontend/src/lib/api.ts` | `fetchPeople`, `createPerson`, `createGroupPerson`, `renamePerson`, `togglePersonPin`, `deletePerson`, `fetchFaceClusters`, `dismissFaceCluster` |
| `backend/app/main.py` | `/api/people`, `/api/people/group`, `/api/people/clusters`, `/api/people/clusters/dismiss`, `/api/people/{id}/avatar` |
| `backend/app/services/face_clustering.py` | Two-pass vectorized greedy centroid + Union-Find merge clustering |
| `backend/app/db.py` | `list_people`, `get_unassigned_quality_faces`, `load_saved_people_embeddings`, `dismiss_cluster_faces` |
