# Page: Best Shots (`/best-shots`)

## 1. Route, Entrypoint & Implemented Features

- **Route:** `/best-shots`
- **Page File:** `frontend/src/app/best-shots/page.tsx` (`export const dynamic = "force-dynamic"`)
- **Loading Skeleton:** `frontend/src/app/best-shots/loading.tsx` -> `<BestShotsSkeleton />` (also `<Suspense fallback={<BestShotsSkeleton />}>`)
- **Owning Feature Doc:** [`project-brain/features/best-shots/README.md`](../features/best-shots/README.md)
- **URL Search Params:**

| Param | Allowed Values | Default | Reader | Writer |
| :--- | :--- | :--- | :--- | :--- |
| `folder` | Positive integer (`> 0`) | `null` | `best-shots/page.tsx`, `BestShotsClient.tsx` | `router.replace` via `applyFilters` |
| `tier` | `top10` \| `top25` \| `score75` \| `all` | `top10` | `best-shots/page.tsx`, `BestShotsClient.tsx` | `router.replace` via `applyFilters` |
| `focus` | `all` \| `people` \| `scenic` | `all` | `best-shots/page.tsx`, `BestShotsClient.tsx` | `router.replace` via `applyFilters` |
| `sort` | `score` \| `date` \| `size` | `score` | `best-shots/page.tsx`, `BestShotsClient.tsx` | `router.replace` via `applyFilters` |
| `order` | `desc` \| `asc` | `desc` | `best-shots/page.tsx`, `BestShotsClient.tsx` | `router.replace` via `applyFilters` |

*(No utility-inclusion query parameter exists on `/best-shots` or `GET /api/best-shots`; utility categories such as screenshots, documents, WhatsApp images, and blurry shots are always excluded server-side.)*

- **Implemented Features:**
  - Curated hero-shot gallery scoring visible non-utility photos (`0.0`–`0.9999`) by combining CLIP aesthetic contrastive score, face quality bonus, blur sharpness adjustment, megapixel resolution bonus, and favorite bonus.
  - Tier pill bar displaying live counts (`tier_counts`): **Top 10%**, **Top 25%**, **75+ Score** (`score >= 0.75`), and **All**.
  - Subject Focus toggle: **All Subjects** (`all`), **People** (`face_count > 0`), **Scenic** (`face_count === 0`).
  - Searchable **All Folders** dropdown (search input appears when `> 6` folders).
  - Sort dropdown with 4 options: **Highest Score** (`score/desc`), **Newest** (`date/desc`), **Oldest** (`date/asc`), **Largest** (`size/desc`).
  - **Refresh** button passing `fresh=true` to bypass client and backend caches.
  - Paginated `PhotoTimelineView` (`PAGE_SIZE = 120`, `IntersectionObserver` `rootMargin: "400px"`). Groups by date when `sort === "date"`; displays quality score badge when `sort === "score"`.
  - Selection dock (`SelectionDock`): Select All, Favorite/Unfavorite, Add to Album, Open in Studio (`/studio?ids=...` capped at 40 IDs), Download ZIP (`POST /api/photos/download-zip`), Delete to Trash (`POST /api/photos/bulk-delete` via `send2trash`).
  - Full-screen `PhotoLightbox` (`showSimilarity={sort === "score"}`) with `onDeletePhoto` calling `invalidateBestShotsCache()`.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
    URL["/best-shots?folder=&tier=&focus=&sort=&order="] --> SSR["best-shots/page.tsx (Promise.all)"]
    SSR --> SS["statsService.getLibraryStats()"]
    SSR --> BS["bestShotsService.fetchBestShots(limit=120)"]
    BS --> API["GET /api/best-shots"]
    API --> CACHE["RAM best_shots_cache (TTL 300s)"]
    CACHE -->|miss / fresh| PAR["asyncio.gather"]
    PAR --> DB1["db.load_all_photo_embeddings() (RAM float16)"]
    PAR --> DB2["db.get_best_shots_candidates(folder_id) (non-utility, is_locked=FALSE)"]
    DB1 --> SC["best_shots.compute_best_shots()"]
    DB2 --> SC
    SC --> AV["get_aesthetic_vectors() (pos/neg CLIP pair)"]
    SC --> TIER["Compute tiers (top10, top25, score75, all) & sort"]
    TIER --> META["db.get_explore_photos_metadata(page_ids, folder_id)"]
    META --> API
    API --> BS
    BS --> UI["BestShotsClient (PhotoTimelineView)"]
```

---

## 3. Function-by-Function Deep Walkthroughs

### `get_aesthetic_vectors(clip_engine)` (`backend/app/services/best_shots.py`)
- **Logic:** Cached per `id(clip_engine)` behind `_aesthetic_lock` (also warmed on FastAPI startup if CLIP is available locally). Encodes 2 positive and 2 negative prompts, averages each group, and L2-normalizes both vectors:
  - **Positive prompts:**
    1. `"an award-winning sharp, well-composed, vibrant photograph with balanced lighting"`
    2. `"a candid, expressive portrait or scenic travel photo with clear subject focus"`
  - **Negative prompts:**
    1. `"a blurry, dark, underexposed, out-of-focus accidental snapshot"`
    2. `"a cluttered screenshot, receipt, document, or plain blank image"`

### `compute_best_shots(candidates, clip_photo_ids, clip_matrix, clip_engine, focus)` (`backend/app/services/best_shots.py`)
- **Input Variables:**

| Variable | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `candidates` | `list[dict]` | required | Visible non-utility photos with `max_face_score`, `face_count`, `overall_blur_score`, `width`, `height`, `is_favorite`, `taken_at`, `file_size` |
| `clip_photo_ids` / `clip_matrix` | `np.ndarray` | required | RAM-cached CLIP embeddings |
| `clip_engine` | `ClipEngine` | required | Local ONNX Runtime CLIP encoder |
| `focus` | `"all" \| "people" \| "scenic"` | `"all"` | Subject filter (`people`: `face_count > 0`; `scenic`: `face_count == 0`) |

- **Exact Scoring Formula & Thresholds:**
  1. **CLIP Aesthetic Score (`clip_score`):**
     - Raw contrastive difference: $d_i = (v_i \cdot \hat{p}_{\text{pos}}) - (v_i \cdot \hat{p}_{\text{neg}})$
     - Percentile normalization across the current candidate set:
       $$\text{clip\_score}_i = \mathrm{clip}\!\left(\frac{d_i - P_5(d)}{\max(P_{95}(d) - P_5(d),\ 10^{-4})},\ 0.0,\ 1.0\right)$$
     - Fallback when photo lacks a CLIP embedding: **`0.45`**.
  2. **Face Bonus (`face_bonus`):**
     - If `face_count > 0`: **`+0.14`** if `max_face_score >= 0.72`, else **`+0.06`**. If `face_count > 12` (crowded frame), multiplied by **`0.6`** (`0.084` or `0.036`).
     - If `face_count == 0`: **`+0.04`**.
  3. **Blur Adjustment (`blur_adj`):**
     - `overall_blur_score is None`: **`0.0`**
     - `< 25.0`: **`-0.18`**
     - `>= 85.0`: **`+0.08`**
     - `25.0 <= b < 85.0`: **`+0.02`**
  4. **Resolution Bonus (`res_bonus`, `mp = width * height / 1_000_000`):**
     - `mp >= 8.0`: **`+0.06`**
     - `2.0 <= mp < 8.0`: **`+0.02`**
     - `mp < 2.0`: **`-0.05`**
  5. **Favorite Bonus (`fav_bonus`):** **`+0.05`** if `is_favorite`, else **`0.0`**.
  6. **Final Clamped Score:**
     $$\text{score}_i = \mathrm{round}\big(\mathrm{clip}(0.68 \cdot \text{clip\_score}_i + \text{face\_bonus} + \text{blur\_adj} + \text{res\_bonus} + \text{fav\_bonus},\ 0.0,\ 0.9999),\ 4\big)$$
  7. Sorted descending by `(-score, -photo_id)`.

- **Worked Example:** A favorited 12 MP portrait (`face_count=2`, `max_face_score=0.84`, `blur=110.0`) with `clip_score=0.80`:
  `0.68 * 0.80 + 0.14 + 0.08 + 0.06 + 0.05 = 0.544 + 0.33 = 0.8740`.

### `get_best_shots_endpoint(...)` (`backend/app/main.py`, `GET /api/best-shots`)
- **Accepted Query Params:** `folder_id`, `tier` (`top10|top25|score75|all`), `focus` (`all|people|scenic`), `sort` (`score|date|size`), `order` (`asc|desc`), `limit` (`1..500`, default `120`), `offset` (`>=0`), `fresh` (`bool`).
- **Tier Slicing Formulas:**
  - `top10_n = max(1, (scored_total + 9) // 10)` when `scored_total > 0` (ceiling 10%).
  - `top25_n = max(1, (scored_total + 3) // 4)` when `scored_total > 0` (ceiling 25%).
  - `score75_items = [x for x in scored_all if x["score"] >= 0.75]`.
- **Sorting & Hydration:** Sorts `tier_items` by `score` (reverse or ascending), `size`, or `date`, slices `[offset : offset + limit]`, then hydrates page metadata via `db.get_explore_photos_metadata(page_ids, folder_id)`.

### `db.get_best_shots_candidates(folder_id)` (`backend/app/db.py`)
- Queries `photos p` LEFT JOIN `(SELECT photo_id, MAX(det_score) AS max_face_score FROM faces GROUP BY photo_id) f`.
- Filters `p.is_locked = FALSE` and `(p.utility_category IS NULL OR p.utility_category = 'normal')` by default (always active from `main.py`).

---

## 4. UI-to-Code Lineage Matrix

| UI Element / Card / Control | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Header count subtitle | `BestShotsClient.tsx` | `total`, `data.scored_total` | `get_best_shots_endpoint()` | `GET /api/best-shots` |
| Folder dropdown | `BestShotsClient.tsx` | `stats.synced_folders[]`, URL `folder` | `getFolderLabel()` (`/[/\\]/`) | `GET /api/stats` |
| Sort dropdown | `BestShotsClient.tsx` | URL `sort`, `order` | `get_best_shots_endpoint()` | `GET /api/best-shots` |
| Refresh button | `BestShotsClient.tsx` | `fresh=true` | `loadBestShots({ fresh: true })` | `GET /api/best-shots?fresh=true` |
| Tier pills & counts | `BestShotsClient.tsx` | `tier_counts.{top10,top25,score75,all}` | Ceiling / `>= 0.75` slicing | `GET /api/best-shots` |
| Subject Focus toggle | `BestShotsClient.tsx` | URL `focus` (`all`/`people`/`scenic`) | `compute_best_shots()` `face_count` filter | `GET /api/best-shots?focus=...` |
| Hero shots grid | `PhotoTimelineView.tsx` | `photos[]` (`photo_id`, `similarity` = score, `taken_at`, `is_favorite`) | `compute_best_shots()` + `get_explore_photos_metadata()` | `GET /api/thumbnails/{id}` |
| SelectionDock | `SelectionDock.tsx` | `actions.selectedIds` | `usePhotoActions` | `POST /api/photos/favorite`, `/download-zip`, `/bulk-delete` |
| Lightbox | `PhotoLightbox.tsx` | `lightboxIndex` | `onDeletePhoto` -> `invalidateBestShotsCache()` | `GET /api/images/{id}` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** `folder`, `tier`, `focus`, `sort`, `order` (all synced via `router.replace('/best-shots?' + next, { scroll: false })`).
- **`getGlobalCache` Buckets (`bestShotsService.ts`):**
  - `bestShots:data`, `bestShots:inFlight` (`BoundedMap`, max `300`, TTL `CACHE_TTLS.photosMs` = 1h).
  - Key: `bs:${folderId ?? "all"}:${tier}:${focus}:${sort}:${order}:${limit}:${offset}`.
  - Note: `bestShotsService.ts` does **not** use `React.cache(...)`.
- **Backend RAM Caches:**
  - `best_shots_cache` keyed by `(folder_id, tier, focus, sort, order, limit, offset)` (TTL **`300.0s`** / 5 min).
  - `_aesthetic_vectors` cached per `id(clip_engine)` in `best_shots.py`.
  - `db._clip_matrix_cache` (`float16`).
- **`invalidateCache` Triggers:** `invalidateBestShotsCache()` runs on `"all"` or `"photos"` scope mutations in `api.ts` and on lightbox delete. Backend `_invalidate_stats_cache()` clears `best_shots_cache`.
- **PostgreSQL Materialized Views:** **None.** KwikPic has **no** PostgreSQL Materialized Views (`mvs: []`).

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT** expose a utility-toggle query parameter on `/best-shots` or `GET /api/best-shots` — utility categories (screenshots, receipts, WhatsApp, blurry) are always excluded.
- **Do NOT** normalize CLIP scores globally instead of per candidate scope — `P5`/`P95` normalization inside `compute_best_shots` ensures even single-folder views retain full `0..1` contrast.
- **Do NOT** drop `max(1, ...)` ceiling guards on `top10_n` / `top25_n` for tiny folders, or small folders would display 0 hero shots.
- **Do NOT** skip `photos.is_locked = FALSE`.
- **Do NOT** define TypeScript types inside `BestShotsClient.tsx` — keep them in `frontend/src/types/best-shots.ts`.

---

## 7. Extension Playbook & Source References

**Tuning aesthetic weights or adding a new tier (e.g., `top5`):**
1. Adjust weights/thresholds in `compute_best_shots` (`backend/app/services/best_shots.py`) and clear `best_shots_cache` (or pass `fresh=true`).
2. For a new tier, update the `tier` regex in `GET /api/best-shots` (`backend/app/main.py`), `tier_counts`, `BestShotsTier` (`frontend/src/types/best-shots.ts`), `best-shots/page.tsx`, and `TIER_OPTIONS` in `BestShotsClient.tsx`.
3. Verify:
   ```bash
   cd frontend && npx tsc --noEmit && npm run lint && bun x knip
   cd ../backend && uv run pytest -v
   ```

| File | Responsibility |
| :--- | :--- |
| `frontend/src/app/best-shots/page.tsx` | SSR entrypoint validating `folder`, `tier`, `focus`, `sort`, `order` |
| `frontend/src/app/best-shots/loading.tsx` | Route skeleton (`BestShotsSkeleton`) |
| `frontend/src/components/best-shots/BestShotsClient.tsx` | Tier pills, focus toggle, folder/sort dropdowns, grid, dock, lightbox |
| `frontend/src/lib/bestShotsService.ts` | `bestShots:data` cache (`maxSize=300`, 1h TTL) + `fetchBestShots` |
| `frontend/src/types/best-shots.ts` | `BestShotsResponse`, `BestShotsTier`, `BestShotsFocus`, `BestShotsSortField`, `BestShotsSortOrder` |
| `backend/app/main.py` | `GET /api/best-shots` with `300s` RAM cache & tier slicing |
| `backend/app/services/best_shots.py` | `get_aesthetic_vectors`, `compute_best_shots` |
| `backend/app/db.py` | `load_all_photo_embeddings`, `get_best_shots_candidates`, `get_explore_photos_metadata` |
