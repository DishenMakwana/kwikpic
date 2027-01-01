# Page: Duplicate & Burst Culling (`/culling`)

## 1. Route, Entrypoint & Implemented Features

- **Route:** `/culling`
- **Page File:** `frontend/src/app/culling/page.tsx` (`export const dynamic = "force-dynamic"`)
- **Loading Skeleton:** `frontend/src/app/culling/loading.tsx` -> `<CullingSkeleton />` (note: `<Suspense fallback={<GallerySkeleton />}>` inside `culling/page.tsx`)
- **Owning Feature Doc:** [`project-brain/features/duplicate-culling/README.md`](../features/duplicate-culling/README.md)
- **URL Search Params:**

| Param | Allowed Values | Default | SSR Read? | Writer |
| :--- | :--- | :--- | :--- | :--- |
| `mode` | `all` \| `bursts` \| `duplicates` | `all` | Yes | `window.history.replaceState` |
| `order` | `desc` \| `asc` | `desc` | Yes | `window.history.replaceState` |
| `sort` | `date` \| `size` | `date` | Yes | `window.history.replaceState` |
| `folder` | Positive integer (`/^\d+$/`) | `null` | Yes | `window.history.replaceState` |
| `match` | Float (`0.86`–`0.98`, step `0.02`, `toFixed(2)`) | `0.90` | Yes | `window.history.replaceState` |

- **Implemented Features:**
  - Burst-shot and exact/near-duplicate detection grouped into cards (`PAGE_SIZE = 40`, `IntersectionObserver` `rootMargin: "400px"`).
  - Summary pills: **Groups**, **Redundant** count, and **Reclaimable** disk space (`formatBytes`).
  - **Re-scan All** button (`POST /api/culling/rescan`, resets folder filter to All Folders, invalidates `culling:*` cache, shows toast summary).
  - **Select Non-Best** / **Deselect Non-Best** global toggle selecting every `recommended_delete === true` photo across loaded groups; per-group **Mark Non-Best for Delete** button.
  - Mode switcher (**All** / **Burst Shots** / **Near Duplicates**), searchable **All Folders** dropdown (shown when `> 1` folder), **Match %** slider (`0.86`–`0.98`, step `0.02`, `−`/`+` buttons), **Date / Size** sort switcher, and **Newest ↓ / Oldest ↑ / Largest ↓ / Smallest ↑** direction button.
  - Group badges: **Near Duplicate** (amber) or **Burst Shot** (sky), plus **Cross-folder** (emerald) when `folder_id` spans `> 1` folder.
  - Per-photo cards displaying emerald **Best Shot** badge (`is_best`), deterministic quality score (`Math.round(photo.quality_score) pts`), deletion checkbox, Shift-range hover preview highlight (`useRangeSelect`), and click-to-lightbox when no selection active.
  - `SelectionDock` (`showFavorite={false}`, `showDownloadZip={false}`) + `ConfirmDeleteModal` displaying estimated reclaimed bytes and offline external safety warning (`POST /api/photos/bulk-delete` via `send2trash`).

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
    URL["/culling?mode=&order=&sort=&folder=&match="] --> SSR["culling/page.tsx (Promise.all)"]
    SSR --> SS["statsService.getLibraryStats()"]
    SSR --> CS["cullingService.getCullingGroups(limit=40)"]
    CS --> API["GET /api/culling/groups"]
    API --> DB1["db.get_culling_candidates(folder_id) (is_locked=FALSE)"]
    API --> DB2["db.load_all_photo_embeddings() (RAM float16)"]
    DB1 --> FG["culling.find_culling_groups()"]
    DB2 --> FG
    FG --> P1["Pass 1: Same-folder Burst (<=5s, CLIP >= min_sim)"]
    FG --> P2["Pass 2: Exact SHA-256 (size+w+h bucket)"]
    FG --> P3["Pass 3: Cross-folder Near-Dup (chunked dot >= dup_sim)"]
    P1 --> UF["Union-Find (max_group_size=12)"]
    P2 --> UF
    P3 --> UF
    UF --> QS["score_photo_quality() -> Best Shot + reclaimable_bytes"]
    QS --> API
    API --> UI["CullingClient (Group Cards + SelectionDock)"]
```

---

## 3. Function-by-Function Deep Walkthroughs

### `find_culling_groups(...)` (`backend/app/services/culling.py`)
- **Input Variables:**

| Variable | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `candidates` | `list[dict]` | required | Locked-excluded photos with aggregated face metrics from `faces` |
| `clip_photo_ids` / `clip_matrix` | `np.ndarray` | required | RAM-cached CLIP embeddings |
| `mode` | `"all" \| "bursts" \| "duplicates"` | `"all"` | Group type filter |
| `min_similarity` | `float` | `0.90` | Burst cosine similarity threshold |
| `dup_similarity` | `float` | `0.96` (or `min(0.98, max(0.88, round(min_similarity + 0.03, 3)))` in `main.py`) | Near-duplicate CLIP similarity threshold |
| `max_gap_seconds` | `int` | `5` | Maximum burst timestamp gap |
| `order` / `sort_by` | `"desc"\|"asc"` / `"date"\|"size"` | `"desc"` / `"date"` | Sorts by `latest_ts` or `reclaimable_bytes` |

- **Three-Pass Grouping & Union-Find (`_UnionFind`, `max_group_size=12`):**
  1. **Burst Pass (`mode in ("all", "bursts")`):** Groups candidates by `folder_id` (already sorted by `taken_at ASC, id ASC`). Looks ahead up to `10` frames; stops when `gap > max_gap_seconds`. If both frames have CLIP embeddings, links as `"burst"` when `dot(ci, cj) >= min_similarity`. If missing embeddings, links when `gap <= min(2.0, max_gap_seconds)` (similarity `0.95`).
  2. **Exact Duplicate Pass (`mode in ("all", "duplicates")`):** Buckets by `(file_size, width, height)`. For buckets of size `>= 2`, computes cached `_file_sha256(path)` (1 MB chunks). If file is offline, falls back to signature `meta:{filename_lower}:{round(taken_ts)}`. Links identical signatures as `"duplicate"` (`1.0`).
  3. **Near-Duplicate Pass (`mode in ("all", "duplicates")`):** Runs chunked matrix multiply (`block_size = 512`) over the upper triangle (`col > row`). Links up to `8` matches per row where `sim >= dup_similarity` as `"duplicate"`.
- **Group Kind Precedence:** `"duplicate"` if any edge is `"duplicate"` OR group spans `> 1` folder; otherwise `"burst"`. Filtered to match `mode`.

### `score_photo_quality(item)` (`backend/app/services/culling.py`)
- **Deterministic Quality Score Formula:**
  - Favorite override: `is_favorite == True` -> **`+1000.0`** (always keeps starred photos as Best Shot).
  - If `face_count > 0`:
    - Sharpness: `min(max(max_blur_score, 0.0), 40.0) * 1.5` (up to `60.0`)
    - Frontal pose: `max(0.0, 1.0 - clamp(min_yaw_ratio, 0, 1)) * 25.0` (up to `25.0`)
    - Eye span: `min(max(max_eye_span_ratio, 0.0), 0.45) * 20.0` (up to `9.0`)
    - Detection confidence: `clamp(avg_det_score, 0, 1) * 15.0` (up to `15.0`)
  - Resolution: `min(max(megapixels, 0.0), 24.0) * 0.5` (up to `12.0`).
  - File size tie-breaker: `min(max(size_mb, 0.0), 50.0) * 0.05` (up to `2.5`).
- **Best-Shot Selection:** Sorted by `(-quality_score, taken_ts ASC, photo_id ASC)`. Index `0` gets `is_best = True`, `recommended_delete = False`. All other frames get `recommended_delete = True` and their `file_size` sums into `reclaimable_bytes`.

---

## 4. UI-to-Code Lineage Matrix

| UI Element / Control | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Summary pills (groups/redundant/bytes) | `CullingClient.tsx` | `total_groups`, `total_redundant_photos`, `reclaimable_bytes` | `_compute_culling_payload()` | `GET /api/culling/groups` |
| Re-scan All button | `CullingClient.tsx` | `rescanning` | `rescanCullingGroups()` | `POST /api/culling/rescan` |
| Mode pills (`All`/`Burst`/`Duplicates`) | `CullingClient.tsx` | URL `mode` | `find_culling_groups()` | `GET /api/culling/groups?mode=...` |
| Folder dropdown | `CullingClient.tsx` | `stats.synced_folders[]`, URL `folder` | `getFolderLabel()` (`/[/\\]/`) | `GET /api/stats` |
| Match % slider (`0.86`–`0.98`) | `CullingClient.tsx` | URL `match` | `effective_dup_sim = min(0.98, max(0.88, min_sim + 0.03))` | `GET /api/culling/groups?min_similarity=...` |
| Sort Date / Size & Order | `CullingClient.tsx` | URL `sort`, `order` | `latest_ts` / `reclaimable_bytes` sort | `GET /api/culling/groups?sort=&order=` |
| Group cards & badges | `CullingClient.tsx` | `kind`, `isCrossFolder`, `reclaimable_bytes` | `find_culling_groups()` | `GET /api/culling/groups` |
| Photo card Best Shot & pts | `CullingClient.tsx` | `is_best`, `quality_score`, `recommended_delete` | `score_photo_quality()` | `GET /api/thumbnails/{id}` |
| SelectionDock & Delete Modal | `SelectionDock.tsx`, `ConfirmDeleteModal.tsx` | `selectedIds`, `selectedBytes` | `bulkDeletePhotos()` | `POST /api/photos/bulk-delete` |
| Lightbox | `PhotoLightbox.tsx` | `lightboxPhotos`, `lightboxIndex` | Click without active selection | `GET /api/images/{id}` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** `mode`, `order`, `sort`, `match` (`toFixed(2)`), `folder` — all synced via **`window.history.replaceState`** (no SSR re-render).
- **`getGlobalCache` Buckets (`cullingService.ts`):**
  - `culling:data`, `culling:inFlight` (`BoundedMap`, max `200`, TTL `CACHE_TTLS.photosMs` = 1h; wrapped in `React.cache`).
  - Key: `${folderId ?? "all"}:${mode}:${minSimilarity.toFixed(2)}:${order}:${sort}:${limit}:${offset}`.
- **Backend RAM Caches:** No dedicated culling response cache — computes live from RAM-cached `db.load_all_photo_embeddings()` + SQL `db.get_culling_candidates()`.
- **`invalidateCache` Triggers:** `handleRescanAll` calls `invalidateCullingCache()`; `bulkDeletePhotos` calls `invalidateCache(undefined, "all")`.
- **PostgreSQL Materialized Views:** **None.** KwikPic has **no** PostgreSQL Materialized Views (`mvs: []`).

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT** allow `UnionFind` groups to grow unbounded — `max_group_size = 12` prevents giant daisy-chained photo clusters.
- **Do NOT** remove the `+1000.0` favorite bonus in `score_photo_quality` — user-starred frames must never be auto-flagged for deletion.
- **Do NOT** skip SHA-256 verification on same-`(file_size, width, height)` pairs — metadata fallback applies only when the original file is offline.
- **Do NOT** delete offline external-drive photos during bulk delete (`send2trash` skips them safely).
- **Do NOT** bypass `p.is_locked = FALSE` in `db.get_culling_candidates`.
- **Do NOT** forget that `culling/page.tsx` renders `<Suspense fallback={<GallerySkeleton />}>` while `culling/loading.tsx` renders `<CullingSkeleton />`.

---

## 7. Extension Playbook & Source References

**Tuning burst/duplicate detection or adding a `max_gap_seconds` UI control:**
1. Expose `maxGap` in `CullingClient.tsx` URL params and `CullingQueryParams` (`cullingService.ts`), including it in `buildKey`.
2. Pass `max_gap_seconds` to `GET /api/culling/groups` and `POST /api/culling/rescan` (both already accept it, clamped `1..60`).
3. Verify:
   ```bash
   cd frontend && npx tsc --noEmit && npm run lint && bun x knip
   cd ../backend && uv run pytest -v
   ```

| File | Responsibility |
| :--- | :--- |
| `frontend/src/app/culling/page.tsx` | SSR entrypoint validating `mode`, `order`, `sort`, `folder`, `match` |
| `frontend/src/app/culling/loading.tsx` | Route skeleton (`CullingSkeleton`) |
| `frontend/src/components/CullingClient.tsx` | Mode/folder/match/sort controls, group cards, Best Shot badges, Shift-range select, delete flow |
| `frontend/src/hooks/useRangeSelect.ts` | Shift/Cmd/Ctrl range selection across flattened group photo IDs |
| `frontend/src/lib/cullingService.ts` | `getCullingGroups` (`React.cache` + `culling:data`, 1h TTL) |
| `frontend/src/lib/api.ts` | `rescanCullingGroups`, `bulkDeletePhotos` |
| `backend/app/main.py` | `_compute_culling_payload`, `GET /api/culling/groups`, `POST /api/culling/rescan` |
| `backend/app/services/culling.py` | `find_culling_groups`, `_UnionFind`, `_file_sha256`, `score_photo_quality` |
| `backend/app/db.py` | `get_culling_candidates`, `load_all_photo_embeddings` |
