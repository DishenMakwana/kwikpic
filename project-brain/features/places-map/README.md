---
name: places-map
description: Interactive dark-mode geographic photo explorer backed by MapLibre GL clustering, bounding-box queries, and folder/person filtering. Use when working on /places, GPS coordinate extraction/filtering, map marker clustering, or viewport photo timelines.
status: Verified
routes: ["/places"]
apis: ["GET /api/places/points", "GET /api/places/photos"]
tables: ["photos", "person_photo_matches", "people", "synced_folders"]
mvs: []
last_verified: "2026-12-29"
---

# Feature: Places Map (`places-map`)

## Scope & Boundaries

- **Use when:**
  - Modifying the `/places` route, `PlacesClient`, `PlacesMapCanvas`, or `placesService`.
  - Updating `GET /api/places/points`, `GET /api/places/photos`, `Database.get_geotagged_points`, or `Database.get_photos_in_bounds`.
  - Adjusting MapLibre GL clustering paint/zoom rules, worker loading, Null Island GPS filtering, or map-bound debouncing.
- **Do NOT use when:**
  - Changing EXIF GPS parsing during ingestion (see [photo-library-and-lightbox](../photo-library-and-lightbox/README.md)).
  - Editing Google Takeout sidecar GPS merging (see [google-photos-sync](../google-photos-sync/README.md)).
  - Editing generic gallery/timeline components unrelated to geographic bounds.

## A. Feature Overview & Page Docs

Places plots every unlocked geotagged photo on an interactive dark vector map (`maplibre-gl` `^6.21.0` with Carto Dark Matter GL style and local `/maplibre-gl-worker.mjs`). Users pan/zoom across clustered markers, click clusters to expand or individual dots to open the lightbox, filter by synced folder or saved person, and browse/bulk-manage the photos currently inside the visible map viewport.

- Page documentation: [places.md](../../pages/places.md)

## B. Complete Functionality

- **SSR Initial Hydration (`/places`):** Fetches library stats, saved people list, and all geotagged points in parallel via `Promise.all([getLibraryStats(), getPeopleList(), getPlacesPoints()])`.
- **Map Clustering (`PlacesMapCanvas`):**
  - Renders `GeoPhotoPoint[]` as a GeoJSON source (`"photos"`) with `cluster: true`, `clusterMaxZoom: 14`, `clusterRadius: 48`.
  - Uses stepped circle colors and radii based on `point_count`.
  - Clicking a cluster queries `source.getClusterExpansionZoom(clusterId)` and eases smoothly into the cluster.
  - Clicking an unclustered point invokes `onSelectPhotoId(photo_id)` to open `PhotoLightbox` at the matching index in the viewport list.
  - Auto-fits map bounds on initial load (`duration: 0`) and on filter updates (`duration: 350`, `padding: 48`, `maxZoom: 12`).
- **Viewport Timeline Sync:** Every `moveend` event emits `{ minLat, maxLat, minLng, maxLng }`. `PlacesClient` debounces queries by `180ms` before calling `GET /api/places/photos` (`limit: 100`, `offset: 0`).
- **Cross-Filtering:** Dropdown menus filter both map points and viewport photos by `folder_id` (only shown when `syncedFolders.length > 1`) and `person_id` (only shown when `people.length > 0`). Folder display names split on `/[/\\]/` for macOS and Windows compatibility.
- **Bulk Actions & Lightbox:** Supports `PhotoTimelineView` (grouped by date, favorite toggles, shift/cmd/ctrl range selection), `SelectionDock` (select all, bulk favorite, bulk ZIP via `POST /api/photos/download-zip`, bulk delete via `send2trash` skipping offline external drives), `ConfirmDeleteModal`, and `PhotoLightbox` (`showSimilarity={false}`).

## C. Business Logic & Key Formulas

- **Geotagged Eligibility Guard (SQL):**
  - `photos.is_locked = FALSE`
  - `photos.gps_latitude IS NOT NULL` AND `photos.gps_longitude IS NOT NULL`
  - `(photos.gps_latitude != 0 OR photos.gps_longitude != 0)` (excludes Null Island `0, 0` placeholders)
- **Person Filter Predicate (SQL):**
  ```sql
  EXISTS (
      SELECT 1
      FROM person_photo_matches ppm
      JOIN people pe ON pe.id = ppm.person_id
      WHERE ppm.photo_id = p.id
        AND ppm.person_id = %s
        AND ppm.similarity >= COALESCE(pe.default_threshold, 0.55)
  )
  ```
- **Bounding-Box Query:** `p.gps_latitude BETWEEN min_lat AND max_lat` AND `p.gps_longitude BETWEEN min_lng AND max_lng`, ordered by `COALESCE(p.taken_at, to_timestamp(p.mtime)) DESC, p.id DESC`.
- **MapLibre Cluster Styling Thresholds:**
  - `point_count < 25`: color `#10b981`, radius `18px`
  - `25 <= point_count < 100`: color `#059669`, radius `23px`
  - `point_count >= 100`: color `#047857`, radius `28px`
  - Unclustered point: color `#34d399`, radius `7px`, stroke `#ffffff` (`2px`)
- **Initial Fallback Center & Zoom:** `[72.85, 19.07]`, zoom `5`, `fadeDuration: 0`.
- **Timestamp Fallback:** `COALESCE(p.taken_at, to_timestamp(p.mtime))`.
- **Debounce & Pagination Constants:** Viewport fetch debounce `180ms`; frontend `limit = 100`; backend FastAPI clamps `limit` to `[1, 500]`, `lat` to `[-90.0, 90.0]`, `lng` to `[-180.0, 180.0]`.
- **Folder Label Resolution:** `folder.display_name?.trim()` else last non-empty segment of `folder.folder_path.replace(/[/\\]+$/, "").split(/[/\\]/)`.

## D. End-to-End Execution Flow

```mermaid
sequenceDiagram
    participant U as User / Browser
    participant SSR as app/places/page.tsx
    participant PC as PlacesClient
    participant Map as PlacesMapCanvas (MapLibre GL)
    participant API as FastAPI main.py
    participant DB as Database (db.py)

    U->>SSR: Navigate to /places
    par SSR parallel fetch
        SSR->>API: GET /api/stats (via statsService)
        SSR->>API: GET /api/people (via peopleService)
        SSR->>API: GET /api/places/points (via placesService)
    end
    SSR-->>PC: Hydrate initialStats, initialPeople, initialPoints
    PC->>Map: dynamic import (ssr: false) with /maplibre-gl-worker.mjs
    Map->>Map: Load Carto Dark Matter GL style + add GeoJSON cluster source
    Map->>Map: fitBounds(points) & emitBounds() on load/moveend
    Map-->>PC: onBoundsChange({ minLat, maxLat, minLng, maxLng })
    PC->>PC: Debounce 180ms
    PC->>API: GET /api/places/photos?min_lat=...&max_lat=...&min_lng=...&max_lng=...
    API->>DB: get_photos_in_bounds(...) [is_locked = FALSE]
    DB-->>API: { photos, total, limit, offset, has_more }
    API-->>PC: Render PhotoTimelineView
    U->>Map: Click unclustered marker
    Map-->>PC: onSelectPhotoId(photo_id)
    PC->>U: Open PhotoLightbox at matching index
```

## E. Key Types & Interfaces

From [face-search.ts](../../../frontend/src/types/face-search.ts):

```typescript
export interface GeoPhotoPoint {
  photo_id: number;
  lat: number;
  lng: number;
  filename: string;
  taken_at: string | null;
}

export interface PlacesPointsResponse {
  total_points: number;
  points: GeoPhotoPoint[];
}
```

From [components.ts](../../../frontend/src/types/components.ts):

```typescript
export interface PlacesClientProps {
  initialStats?: LibraryStats | null;
  initialPeople?: Person[] | null;
  initialPoints?: GeoPhotoPoint[] | null;
}

export interface PlacesMapBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export interface PlacesMapCanvasProps {
  points: GeoPhotoPoint[];
  onBoundsChange: (bounds: PlacesMapBounds) => void;
  onSelectPhotoId: (photoId: number) => void;
}
```

## F. Frontend & Backend Implementation

- **App Route:** `frontend/src/app/places/page.tsx` (`dynamic = "force-dynamic"`, runs `Promise.all([getLibraryStats(), getPeopleList(), getPlacesPoints()])`).
- **Components:**
  - `frontend/src/components/PlacesClient.tsx` — uses `next/dynamic` (`ssr: false`) for `PlacesMapCanvas` (explicit import exception in `AGENTS.md`).
  - `frontend/src/components/PlacesMapCanvas.tsx` — sets `maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs")`, uses `https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json`.
  - Shared: `PhotoTimelineView`, `PhotoLightbox`, `SelectionDock`, `ConfirmDeleteModal`, `Sidebar`, `PageTransition`.
- **Hooks:** `usePhotoActions` (`frontend/src/hooks/usePhotoActions.ts`).
- **Services & Caching:**
  - `frontend/src/lib/placesService.ts` — `getPlacesPoints` wrapped in `React.cache(...)` + `getGlobalCache("places:points", 200)` + `getGlobalCache("places:inFlight", 200)` with `CACHE_TTLS.statsIdleMs` (`3_600_000` ms = 1 hour). Cleared by `invalidatePlacesCache()` via `invalidateCache(...)` on `"all"`, `"photos"`, and `"people"` scopes.
  - `frontend/src/lib/api.ts` — `fetchPlacesPoints`, `fetchPlacesPhotos`.
- **Backend Handlers (`backend/app/main.py`):**
  - `GET /api/places/points` (`folder_id`, `person_id`) -> `db.get_geotagged_points`.
  - `GET /api/places/photos` (`min_lat`, `max_lat`, `min_lng`, `max_lng`, `folder_id`, `person_id`, `limit=100`, `offset=0`) -> `db.get_photos_in_bounds`.
- **Static Asset:** `frontend/public/maplibre-gl-worker.mjs` (local worker script for CSP/offline-safe bundling).

## G. Database Structure & Materialized Views

**Materialized Views:** `mvs: []` — KwikPic defines **no** PostgreSQL Materialized Views. Places queries live tables directly, paired with the 1-hour global RAM cache (`placesService.ts`) and in-flight deduplication.

| Table | Relevant Columns | Indexes / Notes |
| --- | --- | --- |
| `photos` | `id`, `folder_id`, `path`, `filename`, `width`, `height`, `taken_at`, `mtime`, `file_size`, `gps_latitude`, `gps_longitude`, `gps_altitude`, `is_favorite`, `is_locked`, `storage_type`, EXIF fields | `idx_photos_folder_id`, `idx_photos_taken_at`, `idx_photos_is_locked` (partial `WHERE is_locked = TRUE`); dominant color columns dropped |
| `person_photo_matches` | `person_id`, `photo_id`, `face_id`, `similarity`, `bbox_json` | PK `(person_id, face_id)`, `idx_ppm_person_sim_photo`, `idx_ppm_photo_id` |
| `people` | `id`, `default_threshold` | Used for per-person similarity threshold join |
| `synced_folders` | `id`, `folder_path`, `display_name`, `photo_count` | Drives folder filter menu |

## H. Edge Cases, Guardrails & Verification

- **Vector Map Engine:** `PlacesMapCanvas` relies exclusively on `maplibre-gl` (`^6.21.0`) and the self-hosted `/maplibre-gl-worker.mjs` worker. Do not swap in an alternative raster map library without replacing the GeoJSON cluster layer and worker setup.
- **Null Island Exclusion:** Photos at `(0, 0)` are excluded at the SQL level so bad EXIF headers do not pile up off the coast of West Africa.
- **Hidden/Locked Guard:** Both `get_geotagged_points` and `get_photos_in_bounds` enforce `p.is_locked = FALSE`.
- **Initial Double-Fetch Guard:** `skippedInitialPointsFetchRef` skips the initial client refetch when SSR `initialPoints` is provided and no filters are active.
- **Marker-to-Lightbox Limitation:** `handleSelectPhotoId` looks up `photo_id` inside the currently fetched `photos` page (`limit: 100`). If more than 100 photos fall inside the current viewport, clicking an older unclustered marker whose photo is beyond offset 100 will not open the lightbox until the user zooms in.
- **Offline Basemap Behavior:** Vector tiles fetch from `basemaps.cartocdn.com`; without internet access, cluster markers remain interactive on the dark `#09090b` background.
- **Cross-Platform Paths:** Always split folder paths using `/[/\\]/`.
- **Verification:**
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && bun x knip
  cd backend && uv run pytest tests/test_places.py -v
  ```

## I. Source Code References

| File | Responsibility |
| --- | --- |
| `frontend/src/app/places/page.tsx` | SSR entrypoint calling `getLibraryStats`, `getPeopleList`, `getPlacesPoints` in parallel |
| `frontend/src/components/PlacesClient.tsx` | Filter state, dynamic MapLibre import, debounced viewport photo loading, selection & lightbox |
| `frontend/src/components/PlacesMapCanvas.tsx` | MapLibre GL map lifecycle, Carto Dark Matter GL style, GeoJSON clustering, click handlers |
| `frontend/public/maplibre-gl-worker.mjs` | Self-hosted MapLibre GL web worker |
| `frontend/src/lib/placesService.ts` | `React.cache` + 1-hour global RAM cache for geotagged points |
| `frontend/src/lib/api.ts` | `fetchPlacesPoints` and `fetchPlacesPhotos` client wrappers |
| `frontend/src/types/face-search.ts` | `GeoPhotoPoint`, `PlacesPointsResponse` |
| `frontend/src/types/components.ts` | `PlacesClientProps`, `PlacesMapBounds`, `PlacesMapCanvasProps` |
| `backend/app/main.py` | `GET /api/places/points` and `GET /api/places/photos` route handlers |
| `backend/app/db.py` | `get_geotagged_points` and `get_photos_in_bounds` SQL queries |
| `backend/tests/test_places.py` | Backend tests for GPS points, Null Island filtering, bounds, and person/folder filters |
