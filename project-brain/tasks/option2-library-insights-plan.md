# Implementation Plan: Option 2 — Library Insights & Camera/Storage Analytics (`/insights`)

> **Status:** Ready for Review  
> **Feature Origin:** Option 2 from [`project-brain/tasks/utilities-ocr-plan.md`](./utilities-ocr-plan.md)  
> **Route:** `/insights` (Sidebar: **Insights** with `BarChart3` icon)  
> **Goal:** Give users a fast, interactive, privacy-preserving analytics dashboard over their KwikPic photo library—visualizing storage consumption, camera & lens gear, exposure/EXIF distributions, shooting rhythm heatmaps, and largest-file drill-downs—using metadata already stored in `kwikpic.photos`.

---

## 1. Research Summary

### 1.1 Industry Benchmarks (Immich-Insights, PhotoPrism, Adobe Lightroom, Google One)
- **Immich + Immich-Insights / `immich-exporter`:** Tracks total asset counts, disk usage, storage breakdown, top camera bodies & lenses, manufacturer leaderboards, exposure distributions (ISO, aperture, focal length, shutter speed), and behavioral rhythm charts (calendar heatmaps, activity by hour of day and day of week, busiest shooting days).
- **PhotoPrism & Adobe Lightroom:** Emphasize EXIF-driven drill-downs—clicking a camera model, lens, ISO range, or focal length filters directly into the matching photos in the library.
- **Google One / Google Photos:** Pairs clean storage allocation gauges with actionable cleanup shortcuts (e.g., jumping straight to large files or duplicate/utility categories).

### 1.2 KwikPic Codebase Audit
1. **Database Schema (`backend/app/db.py`, `photos` table):**
   All required columns already exist in PostgreSQL (`kwikpic.photos`)—no schema migration or backfill is needed:
   - **Storage & Files:** `file_size` (`BIGINT`), `format` (`TEXT`), `storage_type` (`TEXT`, default `'internal'`), `folder_id` (`INTEGER REFERENCES synced_folders(id)`), `width`, `height`, `utility_category` (`TEXT`), `is_favorite` (`BOOLEAN`), `is_locked` (`BOOLEAN`).
   - **Camera & Lens:** `camera_make`, `camera_model`, `lens_make`, `lens_model`, `software`.
   - **Exposure & Optics:** `focal_length` (`DOUBLE PRECISION`), `focal_length_35mm` (`INTEGER`), `f_number` (`DOUBLE PRECISION`), `exposure_time` (`TEXT`), `iso` (`INTEGER`), `flash` (`TEXT`), `white_balance` (`TEXT`).
   - **Temporal & Geo:** `taken_at` (`TIMESTAMPTZ`), `mtime` (`DOUBLE PRECISION`), `gps_latitude`, `gps_longitude`.
2. **Privacy / Vault Rule (`is_locked`):**
   - Just like `get_summary_counts()` in `backend/app/db.py`, all `/insights` queries **must** filter `WHERE is_locked = FALSE` so Hidden Photos never leak into analytics totals, camera counts, or largest-file lists.
3. **Frontend Stack (`frontend/package.json`):**
   - Installed: `next` `16.5.0`, `react` `19.0.0`, `lucide-react` `0.468.0`, `framer-motion` `14.14.0`, `tailwindcss` `4.0.0`.
   - **No heavy charting library** (`recharts`, `chart.js`, etc.) is installed. Building lightweight, zero-dependency, responsive **SVG + Tailwind** visualizations (horizontal bar charts, SVG donut ring, 7×24 / 53×7 shooting heatmap, histogram bars) keeps the bundle fast and 100% consistent with KwikPic's `#09090b` / `#111214` / `#10b981` emerald dark theme.
4. **Architecture Conventions:**
   - Backend endpoint in `backend/app/main.py` with DB aggregations in `backend/app/db.py` (with short TTL cache invalidated on library mutations, matching `/api/stats` in `main.py`).
   - Frontend service in `frontend/src/lib/insightsService.ts` using `cacheRegistry.ts`.
   - Shared TypeScript interfaces in `frontend/src/types/insights.ts` (never inline in components).
   - SSR page in `frontend/src/app/insights/page.tsx` using `Promise.all` parallel preloading (`fetchStats()` + `fetchInsights()` + `fetchFolders()`), paired with a route-matched `frontend/src/app/insights/loading.tsx` skeleton.

---

## 2. Feature Design & User Experience (`/insights`)

### 2.1 Top Controls & Scope Filter
- **Page Header:** Title **"Library Insights"**, subtitle summarizing active scope (e.g., *"Analytics across 18,420 visible photos · 64.2 GB"*).
- **Folder Scope Selector:** Dropdown (`All Folders` + each synced folder from `synced_folders`), synced with URL param `?folder_id=...` so filtered views are shareable and bookmarkable.
- **Year Filter (for Heatmap & Rhythm):** Dropdown (`Last 12 Months`, `All Time`, or specific years present in the library), synced with `?year=...`.
- **Refresh Button:** Re-fetches with `?fresh=true` to bypass the backend stats cache on demand.

### 2.2 Dashboard Sections (6 Modular Cards)

1. **KPI Summary Strip (4 Cards)**
   - **Total Storage:** Formatted size (`GB` / `MB`), average file size, and % of photos with EXIF metadata.
   - **Visible Photos:** Total count (`is_locked = FALSE`), Favorites count, and Geotagged count (with % badge linking to `/places`).
   - **Unique Gear:** Count of distinct camera models and lenses detected.
   - **Date Span:** Earliest → latest `COALESCE(taken_at, to_timestamp(mtime))` and peak shooting month.

2. **Storage & Format Breakdown**
   - **Storage Source Split:** Internal (`storage_type = 'internal'`) vs Google Photos (`storage_type = 'google_photos'`) bar/donut with photo count and bytes.
   - **Top Folders by Size:** Horizontal bar chart showing `folder_name`, photo count, total size, and percentage share. Clicking a folder navigates to `/photos?folder_id=<id>`.
   - **File Format Distribution:** `JPEG`, `HEIC`, `PNG`, `RAW/DNG`, `WEBP`, etc. with count + bytes.
   - **Utility Category Breakdown (if scanned):** Quick summary of Screenshots, Documents, Blurry, WhatsApp sizes with a 1-click link to `/utilities`.

3. **Camera & Lens Leaderboard**
   - **Top Cameras (`camera_make` + `camera_model`):** Ranked horizontal bars (top 10 + `Unknown / No EXIF` summary) with photo count, % share, and total MB/GB.
   - **Top Lenses (`lens_model`):** Ranked horizontal bars (top 10) with photo count and % share.
   - Toggle pill between **By Photo Count** and **By Storage Used**.

4. **Exposure & Optics Distributions (EXIF Histograms)**
   - **Focal Length (35mm equiv. / `COALESCE(focal_length_35mm, ROUND(focal_length))`):** Bucketed histogram (`<24mm Ultra-Wide`, `24–35mm Wide`, `36–70mm Standard`, `71–135mm Portrait`, `>135mm Telephoto`).
   - **Aperture (`f_number`):** Bucketed bars (`f/1.0–1.8`, `f/2.0–2.8`, `f/3.2–5.6`, `f/6.3–11`, `f/14+`).
   - **ISO (`iso`):** Bucketed bars (`≤100`, `101–400`, `401–1600`, `1601–6400`, `6400+`).
   - **Resolution Tiers (`width * height`):** `<2 MP`, `2–8 MP`, `8–16 MP`, `16–32 MP`, `32+ MP`.

5. **Shooting Rhythm & Activity Heatmap**
   - **Calendar Heatmap (GitHub-style):** 53-week × 7-day grid for the selected year (or trailing 365 days) shaded in emerald intensities (`0`, `1–5`, `6–20`, `21–60`, `61+` photos/day) with hover tooltip showing exact date + count.
   - **Monthly Trend Bar Chart:** Photos per month across the selected scope.
   - **Hour-of-Day Rhythm (00:00–23:00):** Compact 24-bar distribution showing golden-hour / daytime / night shooting habits.

6. **Largest Files & Space Hogs (Actionable Cleanup)**
   - Top 10 largest photos (thumbnail, `filename`, dimensions, `camera_model`, `file_size`, folder name).
   - Clicking a row opens the existing `PhotoLightbox` or jumps directly to **Gallery sorted by largest** (`/photos?sort=size&order=desc`) and **Duplicate Cleaner** (`/culling?sort=size&order=desc`).

---

## 3. Backend Implementation Plan

### 3.1 Database Queries (`backend/app/db.py`)
Add `get_library_insights(self, folder_id: int | None = None, year: int | None = None) -> dict`:
- Base predicate: `is_locked = FALSE` + optional `folder_id = %s`.
- Effective timestamp expression: `COALESCE(taken_at, to_timestamp(mtime))`.
- Execute compact SQL aggregations (single connection, parameterized queries, no `N+1` queries):
  1. **Overview & Storage Split:** `COUNT(*)`, `COALESCE(SUM(file_size), 0)`, `COALESCE(AVG(file_size), 0)`, `COUNT(*) FILTER (WHERE is_favorite)`, `COUNT(*) FILTER (WHERE gps_latitude IS NOT NULL AND gps_longitude IS NOT NULL)`, `COUNT(*) FILTER (WHERE camera_model IS NOT NULL AND camera_model <> '')`, `MIN(effective_ts)`, `MAX(effective_ts)`, plus `GROUP BY storage_type`.
  2. **Formats:** `GROUP BY UPPER(COALESCE(NULLIF(TRIM(format), ''), 'UNKNOWN'))` ordered by bytes `DESC` (top 10).
  3. **Folders:** `LEFT JOIN synced_folders sf ON sf.id = p.folder_id` grouped by `p.folder_id, sf.name, sf.path` ordered by bytes `DESC`.
  4. **Cameras & Lenses:**
     - Cameras: `TRIM(CONCAT_WS(' ', NULLIF(TRIM(camera_make), ''), NULLIF(TRIM(camera_model), '')))` (avoiding duplicate make prefix if `camera_model` already starts with `camera_make`), top 10 by count and bytes.
     - Lenses: `NULLIF(TRIM(lens_model), '')`, top 10 by count and bytes.
  5. **EXIF Buckets (`CASE WHEN ...`):** Single-pass `SUM(...) FILTER (WHERE ...)` or grouped bucket queries for Focal Length, Aperture (`f_number`), ISO, and Megapixel tiers.
  6. **Shooting Rhythm:**
     - `available_years`: `DISTINCT EXTRACT(YEAR FROM effective_ts)::INTEGER` ordered `DESC`.
     - `daily_heatmap`: `DATE(effective_ts)` + `COUNT(*)` filtered to `year` (or `NOW() - INTERVAL '365 days'` when `year` is `None`).
     - `monthly_counts`: `TO_CHAR(effective_ts, 'YYYY-MM')` + `COUNT(*)` (last 24 months or selected year).
     - `hourly_counts`: `EXTRACT(HOUR FROM effective_ts)::INTEGER` (`0..23`) + `COUNT(*)`.
  7. **Largest Photos:** Top 10 rows (`id`, `filename`, `path`, `width`, `height`, `file_size`, `format`, `camera_model`, `folder_id`, `taken_at`) ordered by `file_size DESC, id DESC`.

### 3.2 API Endpoint (`backend/app/main.py`)
- Add `GET /api/insights` with query params:
  - `folder_id: int | None = None`
  - `year: int | None = None`
  - `fresh: bool = False`
- Cache results in an in-memory `(timestamp, cache_key, payload)` TTL cache (e.g., `60s`, keyed by `(folder_id, year)`) similar to `stats_cache` in `main.py`, and clear/invalidate it when `fresh=true` or when photos are deleted/locked/synced.
- Keep `main.py` thin: validate params and call `db.get_library_insights(folder_id=folder_id, year=year)`.

### 3.3 Backend Tests (`backend/tests/test_insights.py`)
- Seed temporary/mocked rows in `db` (or unit-test `get_library_insights` SQL logic) verifying:
  - `is_locked = TRUE` photos are strictly excluded from totals, cameras, lenses, heatmap, and largest files.
  - `folder_id` and `year` filters narrow results accurately.
  - Missing/NULL EXIF fields (`camera_model IS NULL`, `iso IS NULL`, `file_size = 0`) never raise division-by-zero or SQL type errors.
  - `GET /api/insights` returns HTTP 200 with expected JSON keys.

---

## 4. Frontend Implementation Plan

### 4.1 Types (`frontend/src/types/insights.ts`)
Define clean, strict TypeScript interfaces:
- `InsightsOverview`, `StorageSplitItem`, `FolderStorageItem`, `FormatBreakdownItem`
- `GearStatItem` (`name`, `count`, `totalBytes`, `sharePct`)
- `DistributionBucket` (`label`, `count`, `sharePct`)
- `DailyHeatmapPoint` (`date`, `count`), `MonthlyTrendPoint` (`month`, `count`), `HourlyActivityPoint` (`hour`, `count`)
- `LargestPhotoItem`
- `LibraryInsightsResponse`

### 4.2 Service Layer (`frontend/src/lib/insightsService.ts`)
- Export `fetchInsights({ folderId, year, fresh }?: ...): Promise<LibraryInsightsResponse>`
- Integrate with `cacheRegistry.ts` (short client cache + invalidation hook alongside `statsService.ts`) so navigating away and back to `/insights` is instant unless `fresh=true` or a mutation occurred.

### 4.3 Route, SSR & Skeleton
- **`frontend/src/app/insights/page.tsx`:** Server Component reading `searchParams` (`folder_id`, `year`), running `Promise.all([fetchStats(), fetchInsights(...), fetchFolders()])`, passing initial data to `<InsightsClient />`.
- **`frontend/src/app/insights/loading.tsx`:** Dedicated route skeleton mirroring the exact `/insights` layout (header + filter bar, 4 KPI skeleton cards, 2×2 chart card skeletons, heatmap strip skeleton, largest-files table skeleton) so parent/other-page skeletons never flash.
- **`frontend/src/components/Sidebar.tsx`:** Add `{ href: "/insights", label: "Insights", icon: BarChart3 }` (placed cleanly near `Utilities` / `Duplicate Cleaner`).

### 4.4 UI Components (`frontend/src/components/insights/`)
Keep components modular and small, with all types imported from `@/types/insights`:
- `InsightsClient.tsx`: Orchestrates URL params (`router.replace` on folder/year change), refresh state, gear metric toggle (`count` vs `bytes`), and lightbox preview for Largest Photos.
- `StorageChartsCard.tsx`: Storage source bar, format distribution pills/bars, and clickable top folders list.
- `GearLeaderboardCard.tsx`: Top cameras & lenses horizontal bar charts with smooth width transitions.
- `ExposureHistogramsCard.tsx`: Tabbed or 2×2 mini-histograms for Focal Length, Aperture, ISO, and Resolution.
- `ShootingHeatmapCard.tsx`: 53×7 SVG/grid calendar heatmap + 24-hour rhythm sparkbars + monthly trend bars with hover tooltips.
- `LargestPhotosCard.tsx`: Top 10 largest photos list with thumbnail (`/api/photos/:id/thumbnail`), size badge, camera/folder metadata, and "View all largest in Gallery" link (`/photos?sort=size&order=desc`).

---

## 5. Verification Plan

1. **Backend:**
   - Run `pytest` on `backend/tests/test_insights.py` (and existing backend tests) to verify `is_locked` exclusion, `folder_id`/`year` filtering, and empty-library edge cases.
2. **Frontend Static Checks:**
   - Run `npm run lint` and `npx tsc --noEmit` inside `frontend/` to confirm zero TypeScript or ESLint errors.
   - Check `bun x knip` (if configured) to ensure no unused exports/files.
3. **End-to-End / Browser Verification:**
   - Navigate to `http://localhost:3002/insights` via the Sidebar **Insights** link.
   - Verify `loading.tsx` skeleton matches the `/insights` layout without flashing another route's skeleton.
   - Verify KPI totals, Storage Split, Top Cameras/Lenses, Exposure Histograms, Shooting Heatmap, and Largest Files render with real library data.
   - Test URL param persistence when changing Folder and Year filters, and confirm clicking a Largest Photo opens the lightbox and clicking "View all largest in Gallery" routes to `/photos?sort=size&order=desc`.
