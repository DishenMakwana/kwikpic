# Page: Library Insights (`/insights`)

## 1. Route, Entrypoint & Implemented Features

- **Route:** `/insights`
- **Page File:** `frontend/src/app/insights/page.tsx` (`export const dynamic = "force-dynamic"`)
- **Loading Skeleton:** `frontend/src/app/insights/loading.tsx` -> `<InsightsSkeleton />` (also `<Suspense fallback={<InsightsSkeleton />}>`)
- **Owning Feature Doc:** [`project-brain/features/library-insights/README.md`](../features/library-insights/README.md)
- **URL Search Params:**

| Param | Allowed Values | Default | Reader | Writer |
| :--- | :--- | :--- | :--- | :--- |
| `folder_id` | Positive integer (`> 0`) | `null` | `insights/page.tsx`, `InsightsClient.tsx` | `router.replace` via `updateFilters` |
| `year` | Integer `>= 1970` (`1970..2100` in FastAPI) | `null` (Last 12 Months) | `insights/page.tsx`, `InsightsClient.tsx` | `router.replace` via `updateFilters` |

*(Note: URL param is `folder_id`, unlike `/photos` or `/explore` which use `folder`.)*

- **Implemented Features:**
  - Searchable **All Folders** dropdown (with search box when `> 6` folders), **Year** selector (`Last 12 Months` or any year in `available_years`), and **Refresh** button (`fresh=true`).
  - **4 KPI Summary Cards:** Total Storage (bytes, avg/photo, `%` with EXIF), Visible Photos (total, favorites count, `%` geotagged link to `/places`), Unique Gear (distinct cameras & lenses), Date Span (`earliest_date → latest_date` + peak month).
  - **`StorageChartsCard`:** Custom SVG donut ring of top 5 file formats, horizontal storage source split bar (`internal` / `external` / `google_photos`), 2×2 format breakdown grid, top 5 folders by disk size (linking to `/photos?folder={id}`), and utilities cleanup footer linking to `/utilities`.
  - **`GearLeaderboardCard`:** **Cameras / Lenses** tab switcher, **Photos / Size** metric toggle, Top Item & EXIF Coverage spotlight cards, and ranked top 6 leaderboard bars with rank badges (`#01` emerald, `#02` sky, `#03` amber).
  - **`ExposureHistogramsCard`:** Interactive 4-tab 5-bucket histogram for **Focal Length**, **Aperture**, **ISO**, and **Megapixels**.
  - **`ShootingHeatmapCard`:** GitHub-style 53–54 week capture contribution heatmap (`< | Year | >` stepper, 5 intensity tiers, hover tooltips), plus **Time of Day (00:00–23:00)** and **Monthly Capture Trend** (last 24 months) bar charts.
  - **`LargestPhotosCard`:** Top 10 heaviest photos with thumbnail, dimensions, format, camera, folder, date, clickable to open `PhotoLightbox`, plus **View all largest in Gallery** link (`/photos?sort=size&order=desc`).

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
    URL["/insights?folder_id=&year="] --> SSR["insights/page.tsx (Promise.all)"]
    SSR --> SS["statsService.getLibraryStats()"]
    SSR --> IS["insightsService.fetchLibraryInsights()"]
    IS --> API["GET /api/insights?folder_id=&year=&fresh="]
    API --> CACHE["RAM insights_cache (TTL 60s, key: folder_id, year)"]
    CACHE -->|miss / fresh| DB["db.get_library_insights(folder_id, year)"]
    DB --> Q1["Overview, Storage, Folders, Formats, Utilities"]
    DB --> Q2["Cameras, Lenses, 4x5 EXIF/Res Buckets"]
    DB --> Q3["Years, Daily Heatmap, Monthly Trend, Hourly, Top 10 Largest"]
    Q1 --> API
    Q2 --> API
    Q3 --> API
    API --> IS
    IS --> UI["InsightsClient (KPIs + 5 Analytics Cards)"]
```

---

## 3. Function-by-Function Deep Walkthroughs

### `InsightsPage({ searchParams })` (`frontend/src/app/insights/page.tsx`)
- **Logic:** Validates `folder_id` (`> 0`) and `year` (`>= 1970`). Executes `Promise.all([getLibraryStats().catch(() => null), fetchLibraryInsights({ folderId: validFolderId, year: validYear }).catch(() => null)])`.

### `db.get_library_insights(folder_id, year)` (`backend/app/db.py`)
- **Scope Filter:** `base_where = "p.is_locked = FALSE"` + optional `AND p.folder_id = %s`.
- **Effective Timestamp:** `COALESCE(p.taken_at, to_timestamp(p.mtime))`.
- **Aggregations (10 SQL queries in single connection):**
  1. **Overview (`ov`):** `COUNT(*)`, `SUM(file_size)`, `AVG(file_size)`, favorites count, geotagged count (`gps_latitude IS NOT NULL AND gps_longitude IS NOT NULL`), EXIF photos count (`NULLIF(TRIM(camera_model), '') IS NOT NULL`), unique cameras, unique lenses, `MIN`/`MAX` effective timestamp.
  2. **Storage Split:** Grouped by `COALESCE(NULLIF(TRIM(p.storage_type), ''), 'internal')`, ordered by `total_bytes DESC`.
  3. **Folders:** `LEFT JOIN synced_folders`, top `12` by `total_bytes DESC`, `share_pct = round(folder_bytes / total_bytes * 100, 1)`.
  4. **Formats:** `UPPER(COALESCE(NULLIF(TRIM(p.format), ''), 'UNKNOWN'))`, top `10` by `total_bytes DESC, count DESC`.
  5. **Utilities:** Groups `utility_category` where `IS NOT NULL AND <> 'normal'`.
  6. **Cameras:** Prepends `camera_make` if `camera_model` does not already start with it (case-insensitive); fallback `'Unknown / No EXIF'`; top `10`.
  7. **Lenses:** Fallback `'Unknown / No Lens EXIF'`; top `10`.
  8. **EXIF & Resolution Histogram Buckets (`dist_row`):**

| Dimension | Bucket 1 | Bucket 2 | Bucket 3 | Bucket 4 | Bucket 5 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Focal Length** (`COALESCE(focal_length_35mm, focal_length)`) | `<24mm` | `24-35mm` | `36-70mm` | `71-135mm` | `>135mm` |
| **Aperture** (`f_number`) | `f/1.0-1.8` (`0..1.8`) | `f/2.0-2.8` (`1.8..2.8`) | `f/3.2-5.6` (`2.8..5.6`) | `f/6.3-11` (`5.6..11`) | `f/14+` (`>11`) |
| **ISO** (`iso`) | `<=100` (`1..100`) | `101-400` | `401-1600` | `1601-6400` | `6400+` |
| **Resolution** (`width * height`) | `<2 MP` | `2-8 MP` | `8-16 MP` | `16-32 MP` | `32+ MP` |

  *(Each bucket's `share_pct` is computed against `sum(bucket_counts)` for that dimension.)*

  9. **Temporal Charts (`year` filter applied):**
     - `available_years`: distinct years desc.
     - `daily_heatmap`: if `year` set, full calendar year; else rolling `NOW() - INTERVAL '365 days'`.
     - `monthly_trend`: latest `24` months reversed chronologically; `peak_month = max(monthly_list, key=count)`.
     - `hourly_activity`: zero-filled 24-slot array (`0..23`).
  10. **Largest Photos:** Top `10` ordered by `file_size DESC, id DESC`.

### `ShootingHeatmapCard` Intensity Scale (`frontend/src/components/insights/ShootingHeatmapCard.tsx`)
- Sunday-aligned 53–54 week grid (`year` Jan 1–Dec 31 or rolling 365 days ending today).
- Cell intensity tiers (`getIntensityClass(count)`): `0` -> `#161b22`, `1..5` -> `#0e4429`, `6..20` -> `#006d32`, `21..60` -> `#26a641`, `>60` -> `#39d353`.

---

## 4. UI-to-Code Lineage Matrix

| UI Card / Chart / Control | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Scope dropdowns (Folder & Year) | `InsightsClient.tsx` | URL `folder_id`, `year`; `available_years` | `db.get_library_insights()` | `GET /api/insights`, `GET /api/stats` |
| Refresh button | `InsightsClient.tsx` | `fresh=true` | `loadInsights(..., true)` | `GET /api/insights?fresh=true` |
| 4 KPI Summary Cards | `InsightsClient.tsx` | `overview.*` | `db.get_library_insights()` | `GET /api/insights` |
| Format Donut SVG & 2×2 grid | `StorageChartsCard.tsx` | `formats[]` (top 5 ring, top 4 chips) | `donutSegments` `useMemo` | `photos.format`, `file_size` |
| Storage Source Split Bar | `StorageChartsCard.tsx` | `storage_split[]` | `GROUP BY storage_type` | `photos.storage_type` |
| Top 5 Folders Bars | `StorageChartsCard.tsx` | `folders[]` (`share_pct`) | `LEFT JOIN synced_folders` | `photos` + `synced_folders` |
| Cleanup Footer Link | `StorageChartsCard.tsx` | `utilities[]` | `cleanupTotalBytes` `useMemo` | `photos.utility_category` -> `/utilities` |
| Cameras / Lenses Leaderboard | `GearLeaderboardCard.tsx` | `cameras[]`, `lenses[]` (top 6 shown) | `db.get_library_insights()` | `photos.camera_make`, `camera_model`, `lens_model` |
| 4 Exposure Histograms | `ExposureHistogramsCard.tsx` | `distributions.{focal_length,aperture,iso,resolution}` | `_build_buckets()` | `focal_length_35mm`/`focal_length`, `f_number`, `iso`, `width*height` |
| Daily Capture Heatmap | `ShootingHeatmapCard.tsx` | `daily_heatmap[]` | `getIntensityClass()` + Sunday-aligned grid | `DATE(COALESCE(taken_at, to_timestamp(mtime)))` |
| Time of Day (00–23) Bar Chart | `ShootingHeatmapCard.tsx` | `hourly_activity[]` | 24-slot fill | `EXTRACT(HOUR FROM effective_ts)` |
| Monthly Trend Bar Chart | `ShootingHeatmapCard.tsx` | `monthly_trend[]` (up to 24 mo) | `TO_CHAR(effective_ts, 'YYYY-MM')` | `GET /api/insights` |
| Top 10 Largest Files & Lightbox | `LargestPhotosCard.tsx`, `PhotoLightbox.tsx` | `largest_photos[]` | `ORDER BY file_size DESC LIMIT 10` | `GET /api/insights`, `GET /api/thumbnails/{id}` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** `folder_id`, `year` (synced via `router.replace(..., { scroll: false })`).
- **`getGlobalCache` Buckets (`insightsService.ts`):**
  - `insights:data`, `insights:inFlight` (`BoundedMap`, max `200`, TTL `CACHE_TTLS.statsIdleMs` = 1h).
  - Key: `insights:${folderId ?? "all"}:${year ?? "recent"}`.
  - Note: `insightsService.ts` does **not** use `React.cache(...)`.
- **Backend RAM Caches:**
  - `insights_cache` keyed by `(folder_id, year)` (TTL **`60.0s`** in `main.py`; bypassed by `fresh=true`; cleared by `_invalidate_stats_cache()`).
- **`invalidateCache` Triggers:** `invalidateInsightsCache()` runs on `"all"` or `"photos"` scope mutations in `api.ts`.
- **PostgreSQL Materialized Views:** **None.** KwikPic has **no** PostgreSQL Materialized Views (`mvs: []`). Insights runs 10 targeted aggregate queries over `photos` + `synced_folders` with a 60s backend RAM cache and 1h frontend cache.

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT** use `?folder=` on `/insights` — this page and API use `folder_id`.
- **Do NOT** drop `p.is_locked = FALSE` from `base_where` — locked photos must never leak into storage totals, gear counts, or Top 10 Largest.
- **Do NOT** forget `p.utility_category <> 'normal'` when aggregating cleanup utilities.
- **Do NOT** replace `p.width::BIGINT * p.height::BIGINT` with 32-bit multiplication (large panorama/RAW dimensions could overflow `INTEGER`).
- **Do NOT** omit `folder` path cross-platform splitting (`/[/\\]/`) in `getFolderLabel`.
- **Do NOT** define TypeScript types inside `frontend/src/components/insights/**` — keep all props/DTOs in `frontend/src/types/insights.ts`.

---

## 7. Extension Playbook & Source References

**Adding a new KPI or distribution histogram (e.g., shutter speed):**
1. Add SQL `COUNT(*) FILTER (...)` columns to `dist_row` and `_build_buckets` in `db.get_library_insights` (`backend/app/db.py`).
2. Add the field to `LibraryInsightsResponse.distributions` and `DistributionTab` in `frontend/src/types/insights.ts`.
3. Add a tab entry in `TABS` inside `frontend/src/components/insights/ExposureHistogramsCard.tsx`.
4. Verify:
   ```bash
   cd frontend && npx tsc --noEmit && npm run lint && bun x knip
   cd ../backend && uv run pytest -v
   ```

| File | Responsibility |
| :--- | :--- |
| `frontend/src/app/insights/page.tsx` | SSR entrypoint validating `folder_id` & `year` |
| `frontend/src/app/insights/loading.tsx` | Route skeleton (`InsightsSkeleton`) |
| `frontend/src/components/insights/InsightsClient.tsx` | Scope selectors, KPI strip, card layout, largest-photos lightbox |
| `frontend/src/components/insights/StorageChartsCard.tsx` | Format donut SVG, storage split bar, top 5 folders, utilities link |
| `frontend/src/components/insights/GearLeaderboardCard.tsx` | Cameras/lenses tabs, photos/size metric toggle, top 6 bars |
| `frontend/src/components/insights/ExposureHistogramsCard.tsx` | 4-tab 5-bucket EXIF & megapixel histograms |
| `frontend/src/components/insights/ShootingHeatmapCard.tsx` | 53–54 week GitHub-style heatmap, hourly & monthly bar charts |
| `frontend/src/components/insights/LargestPhotosCard.tsx` | Top 10 largest photos grid |
| `frontend/src/components/insights/formatters.ts` | `formatBytes`, `formatNumber`, `formatShortDate`, `formatMonthLabel` |
| `frontend/src/lib/insightsService.ts` | `insights:data` cache (`maxSize=200`, 1h TTL) + `fetchLibraryInsights` |
| `frontend/src/types/insights.ts` | `LibraryInsightsResponse` & card prop types |
| `backend/app/main.py` | `GET /api/insights` with `60s` RAM cache |
| `backend/app/db.py` | `get_library_insights` (10 aggregate SQL queries) |
