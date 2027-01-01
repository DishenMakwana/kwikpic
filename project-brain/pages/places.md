# Page Doc: Places Map (`/places`)

> **Parent Feature:** [Places Map (`places-map`)](../features/places-map/README.md) · **Last Verified:** 2026-12-29

---

## 1. Route, Entrypoint & Implemented Features

| Property | Value |
| :--- | :--- |
| **URL Route** | `/places` |
| **Entrypoint File** | [frontend/src/app/places/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/places/page.tsx) |
| **Dynamic Mode** | `export const dynamic = "force-dynamic";` |
| **Loading Skeleton** | [frontend/src/app/places/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/places/loading.tsx) -> `<PlacesSkeleton />` (`PageSkeletons.tsx`) |
| **URL Search Params** | None (filters are client-side state only) |
| **Primary Client View** | [PlacesClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/PlacesClient.tsx) + dynamically imported [PlacesMapCanvas.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/PlacesMapCanvas.tsx) (`ssr: false`) |
| **SSR Parallel Fetch** | `Promise.all([getLibraryStats().catch(() => null), getPeopleList().catch(() => null), getPlacesPoints().catch(() => null)])` |

**Concrete Implemented Features:**
- Interactive WebGL vector map powered by **`maplibre-gl` (`^6.21.0`)** with Carto Dark Matter GL style (`https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json`) and dedicated web worker `/maplibre-gl-worker.mjs` (**NOT Leaflet**).
- GeoJSON source-level clustering (`cluster: true`, `clusterMaxZoom: 14`, `clusterRadius: 48`) with stepped emerald circle colors and radii at counts `25` and `100`.
- Auto-fit viewport bounds (`LngLatBounds`) on initial load and whenever filter results change (`padding: 48`, `maxZoom: 12`).
- Cluster click zoom expansion via `source.getClusterExpansionZoom(clusterId)` and single-pin click opening that photo in `<PhotoLightbox />`.
- Cross-filtering by **Synced Folder** (shown when `syncedFolders.length > 1`) and **Person** (shown when `people.length > 0`) — refetches both map pins and viewport photos.
- Debounced (`180 ms`) bounding-box photo query (`GET /api/places/photos`) rendering a date-grouped timeline grid (`<PhotoTimelineView groupByDate />`) underneath the map.
- Multi-select bulk actions via `usePhotoActions` + `<SelectionDock />`: Select All / Group Select, Bulk Favorite, Bulk ZIP Download (`POST /api/photos/download-zip`), and Bulk Delete (`send2trash` with offline external-drive safety skip via `<ConfirmDeleteModal />`).

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
  subgraph PG["PostgreSQL (kwikpic schema)"]
    PHOTOS["photos (is_locked = FALSE, gps_latitude, gps_longitude)"]
    PPM["person_photo_matches + people"]
    SF["synced_folders"]
  end

  subgraph BE["FastAPI Backend (main.py + db.py)"]
    DB_PTS["db.get_geotagged_points()"]
    DB_BBOX["db.get_photos_in_bounds()"]
    API_PTS["GET /api/places/points"]
    API_BBOX["GET /api/places/photos"]
    API_STATS["GET /api/stats"]
    API_PPL["GET /api/people"]
  end

  subgraph SSR["Next.js SSR (places/page.tsx)"]
    SVC_STATS["statsService.getLibraryStats()"]
    SVC_PPL["peopleService.getPeopleList()"]
    SVC_PTS["placesService.getPlacesPoints()"]
  end

  subgraph UI["Client Components"]
    CLIENT["PlacesClient.tsx"]
    MAP["PlacesMapCanvas.tsx (maplibre-gl, ssr: false)"]
    GRID["PhotoTimelineView + PhotoLightbox + SelectionDock"]
  end

  PHOTOS --> DB_PTS --> API_PTS --> SVC_PTS --> CLIENT
  PPM --> DB_PTS
  SF --> API_STATS --> SVC_STATS --> CLIENT
  API_PPL --> SVC_PPL --> CLIENT
  CLIENT -->|"points[]"| MAP
  MAP -->|"onBoundsChange (180ms debounce)"| CLIENT
  CLIENT -->|"fetchPlacesPhotos(bounds)"| API_BBOX --> DB_BBOX --> PHOTOS
  API_BBOX -->|"photos[], total"| GRID
  MAP -->|"onSelectPhotoId(pid)"| CLIENT --> GRID
```

---

## 3. Function-by-Function Deep Walkthroughs

### 3.1 `db.get_geotagged_points`
- **Source & Signature:** [backend/app/db.py:3203](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/db.py#L3203) — `get_geotagged_points(self, folder_id: int | None = None, person_id: int | None = None) -> list[dict]`
- **Inputs:**

| Parameter | Type | Default | Source |
| :--- | :--- | :--- | :--- |
| `folder_id` | `int \| None` | `None` | Query param `folder_id` on `GET /api/places/points` |
| `person_id` | `int \| None` | `None` | Query param `person_id` on `GET /api/places/points` |

- **Step-by-Step Logic & Precedence:**
  1. Always enforces base guards: `p.is_locked = FALSE`, `p.gps_latitude IS NOT NULL`, `p.gps_longitude IS NOT NULL`, and `(p.gps_latitude != 0 OR p.gps_longitude != 0)` (excludes null-island `(0, 0)` placeholder coordinates).
  2. If `folder_id is not None`, appends `p.folder_id = %s`.
  3. If `person_id is not None`, appends `EXISTS` subquery joining `person_photo_matches ppm` with `people pe` filtering `ppm.similarity >= COALESCE(pe.default_threshold, 0.55)`.
  4. Orders by `COALESCE(p.taken_at, to_timestamp(p.mtime)) DESC, p.id DESC`.
- **Return Object -> UI Display Mapping:**

| Return Field | UI Target |
| :--- | :--- |
| `photo_id` | GeoJSON feature `properties.photo_id` -> `onSelectPhotoId(pid)` |
| `lat`, `lng` | GeoJSON `Point.coordinates = [lng, lat]` (note GeoJSON `[lng, lat]` ordering) |
| `filename` | GeoJSON feature `properties.filename` |
| `taken_at` | GeoJSON feature `properties.taken_at` (ISO string) |

### 3.2 `db.get_photos_in_bounds`
- **Source & Signature:** [backend/app/db.py:3261](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/db.py#L3261) — `get_photos_in_bounds(self, min_lat, max_lat, min_lng, max_lng, folder_id=None, person_id=None, limit=100, offset=0) -> dict`
- **Inputs:**

| Parameter | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `min_lat`, `max_lat` | `float` | `[-90.0, 90.0]` | From `map.getBounds().getSouth() / getNorth()` |
| `min_lng`, `max_lng` | `float` | `[-180.0, 180.0]` | From `map.getBounds().getWest() / getEast()` |
| `folder_id`, `person_id` | `int \| None` | Optional | Same filter semantics as `get_geotagged_points` |
| `limit`, `offset` | `int` | `1..500`, `>=0` | Client currently requests `limit: 100, offset: 0` |

- **Step-by-Step Logic:**
  1. Applies identical `is_locked = FALSE`, non-null, and non-`(0, 0)` guards plus `p.gps_latitude BETWEEN %s AND %s` and `p.gps_longitude BETWEEN %s AND %s`.
  2. Executes `COUNT(*)::INTEGER AS total` query for the exact bounding box, then fetches paginated full photo + EXIF columns ordered by `COALESCE(p.taken_at, to_timestamp(p.mtime)) DESC, p.id DESC`.
  3. Computes `storage_type` fallback via `self._detect_storage_type(path)` (`external` if path starts with `"/Volumes/"`, else `internal`).
  4. Sets placeholder `bbox: [0, 0, 0, 0]` and `similarity: 1.0` to conform to the shared `SearchMatch` DTO.
- **Return Object -> UI Display Mapping:**

| Return Field | UI Target |
| :--- | :--- |
| `photos` | `PhotoTimelineView` grid items + `PhotoLightbox` slide array |
| `total` | Header subtitle (`{totalInBounds} in current map area`) and grid count summary |
| `has_more`, `limit`, `offset` | Returned by API (grid currently renders first `100` photos) |

### 3.3 `PlacesMapCanvas` Clustering & Bounds Emission
- **Source & Signature:** [frontend/src/components/PlacesMapCanvas.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/PlacesMapCanvas.tsx) — `toGeoJson(points: GeoPhotoPoint[])` and MapLibre lifecycle effects.
- **Key Constants & Thresholds:**
  - Worker URL: `maplibregl.setWorkerUrl("/maplibre-gl-worker.mjs")`
  - Base style: `https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json`
  - Default center/zoom (when 0 points): `[72.85, 19.07]`, zoom `5`, `fadeDuration: 0`
  - Cluster config: `cluster: true`, `clusterMaxZoom: 14`, `clusterRadius: 48`
  - Stepped cluster paint:
    - `< 25` points: `#10b981`, radius `18px`
    - `25..99` points: `#059669`, radius `23px`
    - `>= 100` points: `#047857`, radius `28px`
  - Unclustered pin: `#34d399`, radius `7px`, white `2px` stroke.
  - Bounds fit: `padding: 48`, `maxZoom: 12`, `duration: 0` on initial load and `duration: 350` on filter update.

### 3.4 `getPlacesPoints` (SSR Service) & `getFolderLabel`
- **Source:** [frontend/src/lib/placesService.ts:21](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/lib/placesService.ts#L21)
- Wraps `fetch(${getApiBaseUrl()}/api/places/points${suffix}, { cache: "no-store" })` with `React.cache(...)`, in-flight deduplication (`places:inFlight`), and global cache map (`places:points`).
- `getFolderLabel(folder)` in `PlacesClient.tsx` uses `display_name` when present, otherwise splits `folder_path` using cross-platform regex `/[/\\]/`.

---

## 4. UI-to-Code Lineage Matrix

| Visible UI Element | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Header subtitle mapped count | `PlacesClient` | `points.length` | `getPlacesPoints` / `fetchPlacesPoints` | `photos` (`is_locked=FALSE`, non-zero GPS) |
| Header emerald pill badge | `PlacesClient` | `points.length` | `db.get_geotagged_points` | `GET /api/places/points` |
| Header visible-area count | `PlacesClient` | `totalInBounds` (`res.total`) | `db.get_photos_in_bounds` | `GET /api/places/photos` |
| Folder filter dropdown | `PlacesClient` | `stats.synced_folders[]` | `getFolderLabel` | `GET /api/stats` -> `synced_folders` |
| People filter dropdown | `PlacesClient` | `people[]` (`name`, `photo_count`) | `getPeopleList` / `fetchPeople` | `GET /api/people` -> `people` + `person_photo_matches` |
| Map cluster circles & counts | `PlacesMapCanvas` | `point_count`, `point_count_abbreviated` | MapLibre GeoJSON supercluster | `points[]` converted via `toGeoJson` |
| Individual map pins | `PlacesMapCanvas` | `coordinates: [lng, lat]`, `photo_id` | `toGeoJson` | `photos.gps_longitude`, `photos.gps_latitude` |
| Date-grouped photo grid | `PhotoTimelineView` | `photos[]` (`SearchMatch`) | `db.get_photos_in_bounds` | `GET /api/places/photos` |
| Lightbox modal | `PhotoLightbox` | `photos[lightboxIndex]` | `handleSelectPhotoId` | `GET /api/images/{id}` / `/api/photos/{id}/faces` |
| Bulk action dock | `SelectionDock` | `selectedIds`, `downloadingZip` | `usePhotoActions` | `POST /api/photos/favorite`, `/download-zip`, `/bulk-delete` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params / Sync:** None. `/places` does **not** sync `folder_id`, `person_id`, or map center/zoom to the URL.
- **Initial Hydration Guard:** `PlacesClient` uses `skippedInitialPointsFetchRef` so it skips the redundant client-side `fetchPlacesPoints` on mount when SSR provided `initialPoints` and no filters are active.
- **Client Debounce:** Map `moveend` fires `onBoundsChange`, triggering `fetchPlacesPhotos` after a `180 ms` `setTimeout` debounce (cancelled on rapid pan/zoom).
- **SSR / Global Caches (`getGlobalCache`):**

| Service | Cache Bucket(s) | Max Size | TTL Checked in Live Code |
| :--- | :--- | :--- | :--- |
| `placesService.ts` | `places:points`, `places:inFlight` | `200` | `CACHE_TTLS.statsIdleMs` (`3_600_000 ms` / 1 hour) |
| `peopleService.ts` | `people:data`, `people:inFlight` | `200` | `CACHE_TTLS.peopleMs` (`3_600_000 ms` / 1 hour) |
| `statsService.ts` | `stats:data`, `stats:inFlight`, `stats:bgRefresh` | `200` | `3_000 ms` scanning / `3_600_000 ms` idle (`staleGraceMs`: 2 hours) |

- **Backend RAM Caches:** `GET /api/places/points` and `GET /api/places/photos` query PostgreSQL directly (no backend TTL cache). `GET /api/stats` uses `stats_cache` (`3.0 s` TTL).
- **Invalidation Triggers (`api.ts` + `/api/cache/invalidate`):** `invalidatePlacesCache()` is called on scopes `"all"`, `"photos"`, and `"people"` (e.g., folder scan, folder delete, bulk delete, favorite change, person create/update/delete/recompute).
- **PostgreSQL Materialized Views:** **None.** KwikPic has NO PostgreSQL Materialized Views (`mvs: []`). All counts and bounding-box filters execute live SQL against base tables.

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT replace MapLibre GL with Leaflet:** `/places` uses `maplibre-gl` (`^6.21.0`) + `/maplibre-gl-worker.mjs` + Carto Dark Matter GL style. Do not introduce `leaflet` or `react-leaflet`.
- **Do NOT import `PlacesMapCanvas` statically in SSR:** Always keep `dynamic(() => import("@/components/PlacesMapCanvas"), { ssr: false })` because MapLibre references browser WebGL/worker globals.
- **Do NOT swap `[lng, lat]` order:** GeoJSON `Point.coordinates` strictly expects `[p.lng, p.lat]`, while SQL bounding-box params are `min_lat, max_lat, min_lng, max_lng`.
- **Do NOT omit `(gps_latitude != 0 OR gps_longitude != 0)` or `p.is_locked = FALSE`:** Missing cameras sometimes write `(0, 0)` (Null Island), and locked photos must never leak onto the map or grid.
- **Do NOT assume `/` path separators:** Always split `folder_path` with `/[/\\]/` in `getFolderLabel`.
- **Do NOT assume `totalInBounds <= photos.length`:** `fetchPlacesPhotos` requests `limit: 100`, so the header badge accurately reports `totalInBounds` separately from the loaded slice.

---

## 7. Extension Playbook & Source References

**To extend `/places` (e.g., add pagination or URL-synced map bounds):**
1. Add optional search params (`folder_id`, `person_id`) in `frontend/src/app/places/page.tsx` and forward them into `getPlacesPoints(folderId, personId)`.
2. Sync filter changes in `PlacesClient.tsx` via `window.history.replaceState` or `router.replace`.
3. Add a "Load More" sentinel using `res.has_more` and `offset: photos.length` on `fetchPlacesPhotos` (backend already supports `limit <= 500` and `offset >= 0`).
4. Verify with `cd frontend && npm run lint && npx tsc --noEmit && bun x knip && npm run build` and `cd backend && uv run pytest -v`.

| File | Responsibility |
| :--- | :--- |
| [frontend/src/app/places/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/places/page.tsx) | SSR entrypoint running parallel `getLibraryStats`, `getPeopleList`, `getPlacesPoints` |
| [frontend/src/app/places/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/places/loading.tsx) | Route loading boundary rendering `<PlacesSkeleton />` |
| [frontend/src/components/PlacesClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/PlacesClient.tsx) | Filters, debounced viewport fetch, timeline grid, lightbox, bulk actions |
| [frontend/src/components/PlacesMapCanvas.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/PlacesMapCanvas.tsx) | MapLibre GL map, GeoJSON clustering, click handlers, bounds sync |
| [frontend/src/lib/placesService.ts](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/lib/placesService.ts) | SSR `React.cache` + `getGlobalCache` service for map points |
| [backend/app/main.py:2470-2504](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L2470-L2504) | `GET /api/places/points` and `GET /api/places/photos` endpoints |
| [backend/app/db.py:3203-3397](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/db.py#L3203-L3397) | `get_geotagged_points` and `get_photos_in_bounds` PostgreSQL queries |
