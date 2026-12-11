# Implementation Plan: Option 3 — Interactive GPS Map Explorer ("Places" / `/places`)

## Goal Description
Add **Places (`/places`)** to KwikPic: a dark-mode interactive **GPS Photo Map Explorer** modeled after **Apple Photos Places**, **Immich Map**, and **PhotoPrism**. Using `MapLibre GL` (with built-in WebGL Supercluster clustering and CartoDB DarkMatter vector tiles — **zero API keys required**), users can explore geotagged photos on an interactive map, filter by **Folder** or **Saved Person**, and click any pin/cluster or pan the map to browse photos in that area with full `<PhotoLightbox>` support.

---

## Live Codebase & Data Research Findings
Audited against `kwikpic` PostgreSQL & `frontend/package.json`:
- **Total indexed photos:** `18,858`
- **Geotagged photos (`gps_latitude`, `gps_longitude`):** **`519` (`2.8%`)**
- **Real Location Clusters Detected:**
  - `(19.11, 72.82)` — `84` photos (Mumbai)
  - `(18.92, 72.83)` — `60` photos (South Mumbai)
  - `(18.52, 73.86)` — `51` photos (Pune)
  - `(17.94, 73.83)` — `45` photos (Panchgani / Mahabaleshwar)
  - `(15.55, 73.76)` & `(15.49, 73.77)` — `52` photos (Goa)
- **Frontend Stack:** Next.js `16.5.0` App Router + React `19.0.0` + Tailwind CSS `4`.
- **Map Library Choice:** **`maplibre-gl`** (WebGL, built-in native Supercluster GeoJSON clustering, zero React 19 peer-dependency conflicts, CartoDB DarkMatter `https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json` requires no API key). Loaded in a `'use client'` component via `next/dynamic(..., { ssr: false })`.

---

## Architecture Overview

```mermaid
flowchart LR
    DB["PostgreSQL (photos: gps_latitude, gps_longitude, taken_at)"] --> GEO["GET /api/places/points?folder_id=&person_id="]
    GEO --> ML["MapLibre GL (WebGL + Supercluster, DarkMatter style)"]
    ML -->|Click Cluster / Pin / Pan Viewport| LIST["GET /api/places/photos?min_lat=&max_lat=&min_lng=&max_lng="]
    LIST --> GRID["Side/Bottom Photo Strip + PhotoTimelineView + PhotoLightbox"]
```

---

## Proposed Changes

### 1. Database Queries (`backend/app/db.py`)

#### [MODIFY] [db.py](file:///Users/dishen/Downloads/kwikpic/backend/app/db.py)
- Add `get_geotagged_points(folder_id: int | None = None, person_id: int | None = None) -> list[dict]`:
  - Returns lightweight `{ photo_id, lat, lng, taken_at, filename }` for all photos where `gps_latitude IS NOT NULL AND gps_longitude IS NOT NULL AND (gps_latitude != 0 OR gps_longitude != 0)`.
  - Joins `person_photo_matches` when `person_id` is passed so users can view `"Places Dishen visited"`.
- Add `get_photos_in_bounds(min_lat, max_lat, min_lng, max_lng, folder_id=None, person_id=None, limit=100, offset=0) -> dict`:
  - Returns paginated `SearchMatch`-shaped photo records inside the selected map cluster / viewport bounding box, ordered by `taken_at DESC`.

---

### 2. FastAPI Endpoints (`backend/app/main.py`)

#### [MODIFY] [main.py](file:///Users/dishen/Downloads/kwikpic/backend/app/main.py)
- Add `GET /api/places/points?folder_id=...&person_id=...` → `{ total_points, points: [...] }`.
- Add `GET /api/places/photos?min_lat=...&max_lat=...&min_lng=...&max_lng=...&folder_id=...&person_id=...&limit=100&offset=0` → `{ total, has_more, photos: [...] }`.

---

### 3. Frontend Dependencies, Types & API (`frontend/`)

#### [MODIFY] [package.json](file:///Users/dishen/Downloads/kwikpic/frontend/package.json)
- Install `maplibre-gl` (`npm install maplibre-gl`).

#### [MODIFY] [face-search.ts](file:///Users/dishen/Downloads/kwikpic/frontend/src/types/face-search.ts), [components.ts](file:///Users/dishen/Downloads/kwikpic/frontend/src/types/components.ts), [api.ts](file:///Users/dishen/Downloads/kwikpic/frontend/src/lib/api.ts)
- Add `GeoPhotoPoint`, `PlacesPointsResponse`, `PlacesClientProps`, `fetchPlacesPoints(...)`, and `fetchPlacesPhotos(...)`.

---

### 4. Frontend Map UI (`frontend/src/`)

#### [MODIFY] [Sidebar.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/components/Sidebar.tsx)
- Add **`Places`** (`/places`, `MapPin` icon) to `navItems`.

#### [NEW] [page.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/app/places/page.tsx), [loading.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/app/places/loading.tsx), [PlacesClient.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/components/PlacesClient.tsx), [PlacesMapCanvas.tsx](file:///Users/dishen/Downloads/kwikpic/frontend/src/components/PlacesMapCanvas.tsx)
- **Header Toolbar:** Total geotagged photos pill, `All Folders` dropdown, and `All People` dropdown (`"Show places for..."`).
- **Map Canvas (`PlacesMapCanvas.tsx` loaded via `next/dynamic(..., { ssr: false })`):**
  - CartoDB DarkMatter style (`dark-matter-gl-style`).
  - Native MapLibre GeoJSON clustering (`cluster: true`, `clusterRadius: 48`, `clusterMaxZoom: 14`) with emerald cluster circles & counts.
  - Clicking a cluster zooms in (or if at `zoom >= 14` / clicking a pin, loads that location's photos into the timeline panel below/beside the map).
  - Auto-fits bounds to the user's geotagged photos on initial load.
- **Location Photo Panel:** Renders matching photos with `<PhotoTimelineView>` + `<PhotoLightbox>` (including Apple-style face strip & EXIF).

---

## Verification Plan
1. **Backend (`backend/tests/test_places.py`):**
   - Index sample photos with & without GPS coordinates; verify `/api/places/points` excludes `(0, 0)` / `NULL` and `/api/places/photos` filters accurately by bounding box and `person_id`.
   - Run `/Users/dishen/Downloads/kwikpic/backend/.venv/bin/pytest -v`.
2. **Frontend:**
   - `npx tsc --noEmit`, `npm run lint`, and `bun x knip`.
3. **Manual Verification:**
   - Open `/places`, confirm the map auto-centers on your Mumbai/Pune/Goa clusters (`519` photos), click a cluster to zoom and inspect photos in `<PhotoLightbox>`.
