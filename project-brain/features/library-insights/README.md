---
name: library-insights
description: Storage analytics, EXIF camera/lens leaderboards, exposure/resolution histograms, shooting rhythm heatmap, monthly/hourly trends, and largest-files audit for the photo library. Use when working on /insights, GET /api/insights, db.get_library_insights(), or frontend/src/components/insights/*.
status: Verified
routes: ["/insights"]
apis: ["GET /api/insights"]
tables: ["photos", "synced_folders"]
mvs: []
last_verified: "2026-12-29"
---

# Feature: Library Insights (`library-insights`)

## Scope & Boundaries

- **Use when** modifying `/insights`, `GET /api/insights`, `db.get_library_insights()`, storage/format/utility charts, camera & lens leaderboards, exposure histograms (`focal_length`, `aperture`, `iso`, `resolution`), the shooting heatmap, or largest-photos table.
- **Do NOT use when** modifying folder management/scanning (see `photo-library-and-lightbox`) or utility scanning/OCR indexing (see `utilities-and-ocr`).

## A. Feature Overview & Page Docs

Library Insights executes SQL aggregations directly in PostgreSQL (`db.get_library_insights`) scoped optionally by `folder_id` and `year`. Results power five modular visualization cards: storage split/folder/format/utility charts, camera & lens gear leaderboards, tabbed exposure & resolution histograms, a GitHub-style daily shooting heatmap with monthly & hourly activity, and a top-10 largest files audit linked directly to `PhotoLightbox`.

- Page Doc: [insights.md](../../pages/insights.md) — Route `/insights` (`frontend/src/app/insights/page.tsx`)

## B. Complete Functionality

- **Scope Filters:** Optional `folder_id` (`>= 1`) and `year` (`1970..2100`); `fresh=true` bypasses the `60s` backend RAM cache.
- **Overview KPIs:** `total_photos`, `total_bytes`, `avg_bytes`, `favorites_count`, `geotagged_count`, `exif_photos_count`, `unique_cameras`, `unique_lenses`, `earliest_date`, `latest_date`, `peak_month`.
- **Storage & Format Breakdowns:**
  - `storage_split`: `internal` vs `external` counts & bytes.
  - `folders`: top `12` synced folders ordered by `total_bytes DESC` with `share_pct`.
  - `formats`: top `10` uppercase formats ordered by `total_bytes DESC, count DESC` with `share_pct`.
  - `utilities`: counts & bytes per non-null `utility_category` excluding `'normal'`.
- **Gear Leaderboards:** Top `10` cameras (prefixing `camera_make` if absent from `camera_model`) and top `10` lenses, ordered by `count DESC, total_bytes DESC`.
- **Exposure & Resolution Histograms (`distributions`):** Exact 5-bucket histograms for `focal_length`, `aperture`, `iso`, and `resolution`.
- **Temporal Rhythm:**
  - `available_years`: distinct years descending.
  - `daily_heatmap`: trailing `365 days` when `year` is `None`, or full selected `year`.
  - `monthly_trend`: up to `24` most recent months (returned chronologically ascending).
  - `hourly_activity`: zero-filled `0..23` hour array.
- **Largest Photos Audit:** Top `10` files ordered by `file_size DESC, id DESC`, clickable to open `PhotoLightbox`.
- **URL State Sync:** `InsightsClient.tsx` syncs `folder_id` and `year` via `router.replace`.

## C. Business Logic & Key Formulas

### 1. Effective Timestamp & Percentage Helper (`db.get_library_insights`)
```sql
effective_ts = COALESCE(p.taken_at, to_timestamp(p.mtime))
```
```text
_pct(part, total) = 0.0 if total <= 0 else round((part / total) * 100.0, 1)
```
- Folder/Format `share_pct` divides by `total_bytes`.
- Camera/Lens `share_pct` divides by `total_photos`.
- Distribution bucket `share_pct` divides by `sum(bucket_counts)` within that dimension (ignoring NULL/zero EXIF rows).

### 2. Histogram Bucket Boundaries
- **Focal Length (`COALESCE(focal_length_35mm, focal_length)`):** `<24mm` (`<24`), `24-35mm` (`24..35`), `36-70mm` (`>35..70`), `71-135mm` (`>70..135`), `>135mm` (`>135`).
- **Aperture (`f_number`):** `f/1.0-1.8` (`>0..1.8`), `f/2.0-2.8` (`>1.8..2.8`), `f/3.2-5.6` (`>2.8..5.6`), `f/6.3-11` (`>5.6..11.0`), `f/14+` (`>11.0`).
- **ISO (`iso`):** `<=100` (`>0..100`), `101-400` (`>100..400`), `401-1600` (`>400..1600`), `1601-6400` (`>1600..6400`), `6400+` (`>6400`).
- **Resolution (`width::BIGINT * height::BIGINT`):** `<2 MP` (`<2,000,000`), `2-8 MP` (`2M..8M-1`), `8-16 MP` (`8M..16M-1`), `16-32 MP` (`16M..32M-1`), `32+ MP` (`>=32,000,000`).

## D. End-to-End Execution Flow

```mermaid
flowchart LR
    UI["Browser (/insights?folder_id=&year=)"] --> SVC["insightsService.ts (1h TTL)"]
    SVC --> API["GET /api/insights"]
    API --> CACHE["insights_cache[(folder_id, year)] (60s RAM TTL)"]
    CACHE -->|miss| DB["db.get_library_insights() (12 SQL aggregations, is_locked = FALSE)"]
    DB --> OUT["LibraryInsightsResponse"]
    OUT --> CARDS["StorageCharts | GearLeaderboard | ExposureHistograms | ShootingHeatmap | LargestPhotos"]
```

## E. Key Types & Interfaces

From `frontend/src/types/insights.ts`:

```typescript
export type DistributionTab = "focal_length" | "aperture" | "iso" | "resolution";

export interface LibraryInsightsResponse {
  scope: { folder_id: number | null; year: number | null };
  overview: {
    total_photos: number;
    total_bytes: number;
    avg_bytes: number;
    favorites_count: number;
    geotagged_count: number;
    exif_photos_count: number;
    unique_cameras: number;
    unique_lenses: number;
    earliest_date: string | null;
    latest_date: string | null;
    peak_month: { month: string; count: number } | null;
  };
  storage_split: { storage_type: string; count: number; total_bytes: number }[];
  folders: {
    folder_id: number | null;
    name: string;
    path: string | null;
    count: number;
    total_bytes: number;
    share_pct: number;
  }[];
  formats: { format: string; count: number; total_bytes: number; share_pct: number }[];
  utilities: { category: string; count: number; total_bytes: number }[];
  cameras: { name: string; count: number; total_bytes: number; share_pct: number }[];
  lenses: { name: string; count: number; total_bytes: number; share_pct: number }[];
  distributions: {
    focal_length: { label: string; count: number; share_pct: number }[];
    aperture: { label: string; count: number; share_pct: number }[];
    iso: { label: string; count: number; share_pct: number }[];
    resolution: { label: string; count: number; share_pct: number }[];
  };
  available_years: number[];
  daily_heatmap: { date: string; count: number }[];
  monthly_trend: { month: string; count: number }[];
  hourly_activity: { hour: number; count: number }[];
  largest_photos: {
    id: number;
    filename: string;
    path: string;
    width: number;
    height: number;
    file_size: number;
    format: string | null;
    camera_model: string | null;
    folder_id: number | null;
    folder_name: string | null;
    taken_at: string | null;
  }[];
}
```

## F. Frontend & Backend Implementation

- **Route:** `frontend/src/app/insights/page.tsx` + `loading.tsx` — SSR `Promise.all([getLibraryStats(), fetchLibraryInsights(...)])`.
- **Components (`frontend/src/components/insights/`):** `InsightsClient.tsx`, `StorageChartsCard.tsx`, `GearLeaderboardCard.tsx`, `ExposureHistogramsCard.tsx`, `ShootingHeatmapCard.tsx`, `LargestPhotosCard.tsx`, `formatters.ts` (`formatBytes`, `formatNumber`, `formatShortDate`, `formatMonthLabel`).
- **Frontend Service & Cache (`frontend/src/lib/insightsService.ts`):** `insights:data` / `insights:inFlight` (TTL `CACHE_TTLS.statsIdleMs` = 1 hour, max `200`). Invalidated by `invalidateInsightsCache()`.
- **Backend Endpoint (`backend/app/main.py`):** `GET /api/insights` (`insights_cache`, TTL `60.0s`, keyed by `(folder_id, year)`, cleared by `_invalidate_stats_cache()`).
- **Backend DB Method:** `app/db.py` (`get_library_insights`).

## G. Database Structure & Materialized Views

KwikPic uses **`mvs: []` — no PostgreSQL Materialized Views**. Aggregations run live on PostgreSQL `photos` + `synced_folders`, buffered behind the `60s` backend `insights_cache` and `1h` frontend `insightsService.ts` cache.

| Table | Key Columns & Constraints | Relevant Indexes |
| :--- | :--- | :--- |
| `photos` | `id`, `folder_id`, `file_size`, `storage_type`, `format`, `utility_category`, `camera_make`, `camera_model`, `lens_model`, `focal_length`, `focal_length_35mm`, `f_number`, `iso`, `width`, `height`, `gps_latitude`, `gps_longitude`, `is_favorite`, `taken_at`, `mtime`, `is_locked BOOLEAN DEFAULT FALSE` | `idx_photos_folder_id`, `idx_photos_taken_at`, `idx_photos_storage_type`, `idx_photos_is_locked` (partial) |
| `synced_folders` | `id SERIAL PK`, `display_name TEXT`, `folder_path TEXT` | `idx_synced_folders_last_synced` |

## H. Edge Cases, Guardrails & Verification

- **Locked Photos Guard:** `base_where = "p.is_locked = FALSE"` applies across every query inside `get_library_insights()`.
- **64-bit Pixel Multiplication:** Resolution buckets cast `width::BIGINT * height::BIGINT` to avoid 32-bit integer overflow on high-megapixel panoramas.
- **Make/Model Deduplication:** Camera leaderboard avoids `"Canon Canon EOS R6"` by checking `LOWER(TRIM(camera_model)) NOT LIKE LOWER(TRIM(camera_make)) || '%'`.
- **Empty Library:** Returns zeroed counts, `peak_month: null`, empty arrays, and 24 zero-filled `hourly_activity` entries.
- **Verification Commands:**
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && bun x knip
  cd backend && uv run pytest -v tests/test_insights.py
  ```

## I. Source Code References

| File | Responsibility |
| :--- | :--- |
| `backend/app/db.py` | `get_library_insights()` — overview, storage, gear, histograms, heatmap, largest photos |
| `backend/app/main.py` | `GET /api/insights` with `insights_cache` (`60s` TTL) |
| `frontend/src/app/insights/page.tsx` | SSR entrypoint for `/insights` |
| `frontend/src/components/insights/InsightsClient.tsx` | Filter state, URL sync, card orchestration, lightbox launch |
| `frontend/src/components/insights/StorageChartsCard.tsx` | Internal/external split, folders, formats, utilities charts |
| `frontend/src/components/insights/GearLeaderboardCard.tsx` | Top 10 cameras and lenses leaderboards |
| `frontend/src/components/insights/ExposureHistogramsCard.tsx` | Tabbed focal length, aperture, ISO, and resolution histograms |
| `frontend/src/components/insights/ShootingHeatmapCard.tsx` | Daily shooting heatmap, monthly trend, 24-hour activity |
| `frontend/src/components/insights/LargestPhotosCard.tsx` | Top 10 largest files audit table |
| `frontend/src/components/insights/formatters.ts` | `formatBytes`, `formatNumber`, `formatShortDate`, `formatMonthLabel` |
| `frontend/src/lib/insightsService.ts` | Global TTL + in-flight cache (`1h` TTL) |
| `frontend/src/types/insights.ts` | `LibraryInsightsResponse` and card prop interfaces |
