# Page: Utilities & Local OCR (`/utilities`)

## 1. Route, Entrypoint & Implemented Features

- **Route:** `/utilities`
- **Page File:** `frontend/src/app/utilities/page.tsx` (`export const dynamic = "force-dynamic"`)
- **Loading Skeleton:** `frontend/src/app/utilities/loading.tsx` -> `<UtilitiesSkeleton />` (also `<Suspense fallback={<UtilitiesSkeleton />}>`)
- **Owning Feature Doc:** [`project-brain/features/utilities-and-ocr/README.md`](../features/utilities-and-ocr/README.md)
- **URL Search Params:**

| Param | Allowed Values | Default | SSR Read? | Writer |
| :--- | :--- | :--- | :--- | :--- |
| `category` | `all` \| `whatsapp` \| `screenshot` \| `document` \| `blurry` | `all` | Yes | `window.history.replaceState` |
| `q` | String (debounced `300ms`) | `""` | Yes | `window.history.replaceState` |
| `sort` | `date` \| `size` | `date` | Yes | `window.history.replaceState` |
| `order` | `desc` \| `asc` | `desc` | Yes | `window.history.replaceState` |
| `blur` | Numeric (`20`–`200`; presets: Strict `45`, Balanced `75`, Sensitive `115`) | `75` | Yes | `window.history.replaceState` |

- **Implemented Features:**
  - **4 interactive summary category cards** (clicking toggles category filter on/off back to `"all"`): **WhatsApp Images**, **Screenshots**, **Documents & Receipts**, and **Blurry Photos**, each showing count and total byte footprint.
  - **Scan Library** (`force=false`, incremental) and **Re-scan All** (`force=true`) buttons kicking off background worker `UtilitiesBackfillService` (`POST /api/utilities/scan`) with live progress bar polling `GET /api/utilities/status` every `1500ms`. (Backend also provides `POST /api/utilities/cancel`.)
  - Full-text **OCR Search bar** (`300ms` debounce) querying PostgreSQL GIN index `idx_photo_ocr_fts`, `ILIKE` substring match, and filename.
  - Dynamic **Blur Threshold** presets (**Strict** `< 45`, **Balanced** `< 75`, **Sensitive** `< 115`) re-evaluating blurry classification live in SQL without re-running the scan.
  - Sort By (**Date** / **Size**) and direction (**Newest ↓** / **Oldest ↑** / **Largest ↓** / **Smallest ↑**).
  - Paginated `PhotoTimelineView` (`PAGE_SIZE = 100`, `IntersectionObserver` `rootMargin: "320px"`).
  - Selection dock (`SelectionDock`): Select All, Favorite/Unfavorite, Add to Album, Download ZIP (`POST /api/photos/download-zip`), Delete to Trash (`POST /api/photos/bulk-delete` via `send2trash`).
  - Full-screen `PhotoLightbox` fetching per-photo OCR text on demand via `GET /api/photos/{photo_id}/ocr` and refreshing summary after deletion.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
    URL["/utilities?category=&q=&sort=&order=&blur="] --> SSR["utilities/page.tsx (Promise.all)"]
    SSR --> SS["statsService.getLibraryStats()"]
    SSR --> US1["utilitiesService.getUtilitiesSummary()"]
    SSR --> US2["utilitiesService.getUtilitiesPhotos(limit=100)"]
    US1 --> API1["GET /api/utilities/summary?blur_threshold=75"]
    API1 --> CACHE["RAM utilities_summary_cache (TTL 60s, skipped while running)"]
    CACHE -->|miss| DB1["db.get_utilities_summary() (photos + photo_ocr)"]
    US2 --> API2["GET /api/utilities/photos"]
    API2 --> DB2["db.list_utility_photos() (idx_photo_ocr_fts GIN + ILIKE)"]
    SSR --> UI["UtilitiesClient"]

    UI -->|Scan Library / Re-scan All| SCAN["POST /api/utilities/scan { force }"]
    SCAN --> BG["UtilitiesBackfillService (daemon thread, batch 100)"]
    BG --> CLF["utilities.classify_photo_utility()"]
    CLF --> BLUR["compute_image_blur_score() (3x3 patches, top-2 mean Laplacian)"]
    CLF --> OCR["extract_text_local(): Apple Vision (macOS) / RapidOCR (Win/Linux)"]
    BG --> UP["db.upsert_photo_utility_and_ocr() (photos + photo_ocr)"]
    UI -->|Poll 1500ms| ST["GET /api/utilities/status"]
```

---

## 3. Function-by-Function Deep Walkthroughs

### `classify_photo_utility(photo, image_path, blur_threshold=75.0)` (`backend/app/services/utilities.py`)
- **Strict Classification Precedence (first match wins):**
  1. **`whatsapp`:** `is_whatsapp_candidate(photo)` matches filename regex `(^|[-_])wa\d{3,}|^(img|vid|aud|ptt)-\d{8}-wa\d+`, `"whatsapp"` in filename, `"/whatsapp"` in normalized path (`replace("\\", "/")`), or `"whatsapp"` in EXIF `software`.
  2. **`screenshot`:** `is_screenshot_candidate(photo)` matches `"screenshot"`/`"screen shot"` in filename, `"screenshot"`/`"screencapture"` in EXIF `software`, OR camera-less PNG (`format`/`ext` is `.png`, no `camera_make`/`camera_model`, `width >= 300 && height >= 300`).
  3. **`document`:** Extracted OCR text has `len(stripped) >= 25` AND `len(stripped.split()) >= 5` AND `confidence >= 0.45`.
  4. **`blurry`:** `blur_score is not None and blur_score < blur_threshold` (`75.0` default).
  5. Otherwise returns `None` (normal photo). Always returns `(category, blur_score, text, conf)` so OCR text is persisted even for non-document photos (e.g., screenshots and WhatsApp images).

### `compute_image_blur_score(image_path)` (`backend/app/services/utilities.py`)
- **Step-by-Step Formula:**
  1. Loads grayscale with `cv2.imread(..., cv2.IMREAD_GRAYSCALE)`.
  2. Downscales longest edge to `480px` (`cv2.INTER_AREA`).
  3. If `h >= 90 and w >= 90`, splits into a `3×3` grid, computes `cv2.Laplacian(patch, cv2.CV_64F).var()` per patch, sorts descending, and returns the **mean of the top 2 sharpest patches** (prevents sharp portrait subjects with heavy bokeh from being misflagged as blurry).
  4. For tiny images (`< 90px`), returns full-frame Laplacian variance.

### `extract_text_local(image_path)` (`backend/app/services/utilities.py`)
- **Cross-Platform OCR Dispatch:**
  - **macOS (`darwin`):** `Vision.VNRecognizeTextRequest` at `VNRequestTextRecognitionLevelAccurate` with language correction (`pyobjc-framework-vision`, `pyobjc-framework-quartz`).
  - **Windows / Linux (`!= darwin`):** `RapidOCR()` lazy singleton (`rapidocr-onnxruntime`), thread-safe behind `_rapid_ocr_lock`.
  - Returns `(newline_joined_text, round(avg_confidence, 4))`.

### `UtilitiesBackfillService` (`backend/app/services/utilities_backfill.py`)
- Daemon thread (`kwikpic-utilities-backfill`) processing `db.get_photos_for_utilities_scan(force, limit=100, last_id)` via keyset pagination.
- Image path resolution order (`_resolve_image_path`): `previews/{id}.webp` -> original `path` -> `thumbs/{id}.jpg`.
- Persists each photo immediately via `db.upsert_photo_utility_and_ocr`.

### `db.get_utilities_summary` & `db.list_utility_photos` (`backend/app/db.py`)
- **Live Blur Threshold:** Counts/lists blurry photos as `utility_category = 'blurry' OR (utility_category IS NULL AND overall_blur_score IS NOT NULL AND overall_blur_score < %s)`.
- **OCR FTS Query:** When `q` is non-empty, filters via:
  `to_tsvector('english', COALESCE(o.extracted_text, '')) @@ plainto_tsquery('english', %s) OR COALESCE(o.extracted_text, '') ILIKE %s OR p.filename ILIKE %s` (backed by GIN index `idx_photo_ocr_fts`).
- **Default Unfiltered Scope:** When `category == "all"` and `q` is empty, shows only photos with `utility_category IS NOT NULL OR overall_blur_score < blur_threshold`.

---

## 4. UI-to-Code Lineage Matrix

| UI Element / Card / Control | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Header subtitle (OCR & analyzed counts) | `UtilitiesClient.tsx` | `summary.ocr_indexed_count`, `scanned_count` | `db.get_utilities_summary()` | `GET /api/utilities/summary` |
| Scan Library / Re-scan All buttons | `UtilitiesClient.tsx` | `scanStatus` | `startUtilitiesScan(force)` | `POST /api/utilities/scan` |
| Progress bar banner | `UtilitiesClient.tsx` | `scanStatus.{processed,total,status}` | Polled every `1500ms` | `GET /api/utilities/status` |
| 4 Category Cards (WhatsApp/Screen/Doc/Blurry) | `UtilitiesClient.tsx` | `{whatsapp,screenshots,documents,blurry}_{count,bytes}` | `db.get_utilities_summary()` | `GET /api/utilities/summary` |
| OCR Search Input | `UtilitiesClient.tsx` | URL `q` (debounced `300ms`) | `db.list_utility_photos()` (`idx_photo_ocr_fts`) | `GET /api/utilities/photos?q=...` |
| Blur Threshold Pills (`45`/`75`/`115`) | `UtilitiesClient.tsx` | URL `blur` | Live SQL `< blur_threshold` | `GET /api/utilities/summary` & `/photos` |
| Sort Date / Size & Order | `UtilitiesClient.tsx` | URL `sort`, `order` | `db.list_utility_photos()` `ORDER BY` | `GET /api/utilities/photos` |
| Photo Grid | `PhotoTimelineView.tsx` | `photos[]` (`utility_category`, `overall_blur_score`, `ocr_snippet`) | `db.list_utility_photos()` | `GET /api/thumbnails/{id}` |
| SelectionDock | `SelectionDock.tsx` | `selectedIds` | `usePhotoActions` | `POST /api/photos/favorite`, `/download-zip`, `/bulk-delete` |
| Lightbox OCR tab | `PhotoLightbox.tsx` | `text`, `confidence` | `db.get_photo_ocr()` | `GET /api/photos/{photo_id}/ocr` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** `category`, `sort`, `order`, `blur`, `q` — all synced via **`window.history.replaceState`**.
- **`getGlobalCache` Buckets (`utilitiesService.ts`):**
  - `utilities:data`, `utilities:inFlight` (`BoundedMap`, max `200`, TTL `CACHE_TTLS.statsIdleMs` = 1h; wrapped in `React.cache`).
  - `utilities:photos`, `utilities:photosInFlight` (`BoundedMap`, max `300`, TTL `CACHE_TTLS.photosMs` = 1h; wrapped in `React.cache`).
  - **Subtle Cache Note:** `SUMMARY_KEY` in `utilitiesService.ts` is currently a single key `"utilities:summary"` (not keyed by `blurThreshold`), whereas `api.ts` calls `fetchUtilitiesSummary(blurThreshold)` directly for interactive threshold updates.
- **Backend RAM Caches:**
  - `utilities_summary_cache` keyed by `blur_threshold: float` (TTL **`60.0s`**; bypassed when `fresh=true` or `utilities_backfill` status is `"running"`; cleared immediately by `POST /api/utilities/scan` and `_invalidate_stats_cache()`).
- **`invalidateCache` Triggers:** `invalidateUtilitiesCache()` runs on `"all"` or `"photos"` scope mutations in `api.ts`.
- **PostgreSQL Materialized Views:** **None.** KwikPic has **no** PostgreSQL Materialized Views (`mvs: []`). OCR full-text search uses GIN index `idx_photo_ocr_fts` on `photo_ocr`; category lookups use partial index `idx_photos_utility_category`.

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT** import `Vision`/`Foundation` unconditionally or `rapidocr-onnxruntime` unconditionally — keep OS-guarded `try/except` in `utilities.py` and platform markers in `backend/pyproject.toml` (`; sys_platform == 'darwin'` vs `; sys_platform != 'darwin'`).
- **Do NOT** compute single whole-frame Laplacian variance for images `>= 90×90` — the 3×3 top-2 patch mean avoids penalizing sharp portraits with bokeh backgrounds.
- **Do NOT** return cached `utilities_summary_cache` entries while `utilities_backfill` is running.
- **Do NOT** drop `p.is_locked = FALSE` from `get_utilities_summary` or `list_utility_photos`.
- **Do NOT** normalize paths with `/` assumptions only — `is_whatsapp_candidate` replaces `\\` with `/` for Windows paths.
- **Guardrail Note:** The scanning banner copy in `UtilitiesClient.tsx` says "Apple Vision OCR", though on Windows/Linux the backend automatically dispatches to `RapidOCR`.

---

## 7. Extension Playbook & Source References

**Adding a 5th utility category (e.g., `receipt` separate from `document`):**
1. Add detector predicate and precedence rule in `classify_photo_utility` (`backend/app/services/utilities.py`).
2. Add count/bytes `FILTER` aggregates in `db.get_utilities_summary` and branch in `db.list_utility_photos` (`backend/app/db.py`).
3. Add category to `Literal[...]` in `GET /api/utilities/photos` (`backend/app/main.py`), `UtilityCategory` (`frontend/src/types/face-search.ts`), `utilities/page.tsx`, and `cards` in `UtilitiesClient.tsx`.
4. Verify:
   ```bash
   cd frontend && npx tsc --noEmit && npm run lint && bun x knip
   cd ../backend && uv run pytest -v
   ```

| File | Responsibility |
| :--- | :--- |
| `frontend/src/app/utilities/page.tsx` | SSR entrypoint validating `category`, `q`, `sort`, `order`, `blur` |
| `frontend/src/app/utilities/loading.tsx` | Route skeleton (`UtilitiesSkeleton`) |
| `frontend/src/components/UtilitiesClient.tsx` | Category cards, scan progress polling, OCR search, blur presets, grid, dock, lightbox |
| `frontend/src/lib/utilitiesService.ts` | `getUtilitiesSummary` + `getUtilitiesPhotos` (`React.cache`, 1h TTL) |
| `frontend/src/lib/api.ts` | `fetchUtilitiesSummary`, `fetchUtilitiesPhotos`, `startUtilitiesScan`, `fetchUtilitiesStatus` |
| `backend/app/main.py` | `/api/utilities/summary`, `/photos`, `/scan`, `/status`, `/cancel`, `/api/photos/{id}/ocr` |
| `backend/app/services/utilities.py` | WhatsApp/screenshot/document/blur classifiers, Apple Vision & RapidOCR adapters |
| `backend/app/services/utilities_backfill.py` | Daemon thread incremental/forced scan worker |
| `backend/app/db.py` | `get_utilities_summary`, `list_utility_photos`, `upsert_photo_utility_and_ocr`, `get_photo_ocr` |
