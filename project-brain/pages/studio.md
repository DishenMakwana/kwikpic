# Page Doc: Studio Hub (`/studio`)

> **Parent Features:** [Collage Studio (`collage-studio`)](../features/collage-studio/README.md) · [Slideshow Studio (`slideshow-studio`)](../features/slideshow-studio/README.md) · **Last Verified:** 2026-12-29

---

## 1. Route, Entrypoint & Implemented Features

| Property | Value |
| :--- | :--- |
| **URL Route** | `/studio` |
| **Entrypoint File** | [frontend/src/app/studio/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/studio/page.tsx) |
| **Dynamic Mode** | `export const dynamic = "force-dynamic";` |
| **Loading Skeleton** | [frontend/src/app/studio/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/studio/loading.tsx) -> `<StudioSkeleton />` (also `<Suspense fallback={<StudioSkeleton />}>`) |
| **URL Search Params** | `ids` (comma-separated photo IDs, max 40), `album_id` (positive integer) |
| **Primary Client View** | [StudioClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/StudioClient.tsx) (omits `initialMode`, defaulting inside `StudioClient` to `"collage"`) |
| **SSR Parallel Fetch** | `Promise.all([getLibraryStats(), getAlbumsList(), ids \|\| albumId ? fetchStudioPhotos({ ids, albumId }) : Promise.resolve(null)])` |

**Concrete Implemented Features:**
- Unified landing entrypoint used by cross-page links such as `/albums/[id]` (`<Link href="/studio?album_id=${album.id}">Open in Studio</Link>`).
- Renders the full Collage Studio workspace (`initialMode = "collage"` default) with the shared `<StudioGalleryPickerModal />` (folder filter, people face strip, album quick-loader, infinite scroll `PAGE_SIZE = 100`).
- Shares identical renderer, controls, themes, aspect ratios, and `2400 px` export pipeline with `/collage` (see [collage-studio.md](./collage-studio.md)). Slideshow video creation lives at `/slideshow` (see [slideshow-studio.md](./slideshow-studio.md)).

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
  subgraph SRC["Caller Routes"]
    ALB["/albums/[id] -> /studio?album_id=N"]
    SEL["/photos or selection -> /studio?ids=1,2,3"]
  end

  subgraph SSR["Next.js SSR (studio/page.tsx)"]
    STATS["statsService.getLibraryStats()"]
    ALBS["albumsService.getAlbumsList()"]
    STUDIO["studioService.fetchStudioPhotos({ ids, albumId })"]
  end

  subgraph BE["FastAPI Backend"]
    API["GET /api/studio/photos"]
    DB["db.get_album() / db.get_studio_photos_by_ids()"]
  end

  subgraph UI["StudioClient.tsx (default initialMode='collage')"]
    STAGE["InteractiveCollageStage.tsx"]
    PICKER["StudioGalleryPickerModal.tsx"]
  end

  ALB --> SSR
  SEL --> SSR
  STUDIO --> API --> DB
  STATS --> UI
  ALBS --> UI
  STUDIO --> UI
  UI --> STAGE
  UI --> PICKER
  PICKER -->|"onSelectAlbum"| REWRITE["router.replace('/collage?album_id=...')"]
```

---

## 3. Function-by-Function Deep Walkthroughs

### 3.1 `StudioPage` (SSR Loader)
- **Source:** [frontend/src/app/studio/page.tsx:16](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/studio/page.tsx#L16)
- Parses `searchParams.album_id` (`Number.isFinite(albumRaw) && albumRaw > 0`) and trimmed `searchParams.ids`.
- Skips `fetchStudioPhotos` (`Promise.resolve(null)`) when neither `ids` nor `albumId` is provided so opening bare `/studio` avoids an unnecessary backend round-trip.

### 3.2 `StudioGalleryPickerModal` Infinite Loader
- **Source:** [frontend/src/components/studio/StudioGalleryPickerModal.tsx:41](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/StudioGalleryPickerModal.tsx#L41)
- **Data Branches:**
  - When `selectedPersonId !== null`: calls `fetchPersonTimeline(personId, undefined, "desc", 100, offset, nextFolderId)`.
  - Otherwise: calls `fetchAllPhotos({ limit: 100, offset, order: "desc", sort: "date", folderId: nextFolderId })`.
- Uses `IntersectionObserver` (`rootMargin: "300px"`) guarded by `loadingMoreRef` to append pages seamlessly.
- Clicking an album in the sidebar calls `onSelectAlbum(albumId)` -> `StudioClient.handleLoadAlbum`.

### 3.3 `StudioClient.handleLoadAlbum`
- **Source:** [frontend/src/components/studio/StudioClient.tsx:136](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/StudioClient.tsx#L136)
- Fetches `fetchStudioPhotos({ albumId })`, updates `photos`, `title`, resets `slotCount = min(9, max(1, res.photos.length || 4))` and clears `slotTransforms`.
- **Important live-code routing behavior:** `const basePath = mode === "slideshow" ? "/slideshow" : "/collage"; router.replace("${basePath}?album_id=${albumId}", { scroll: false });` — selecting an album from `/studio` navigates the URL to `/collage?album_id=...`.

---

## 4. UI-to-Code Lineage Matrix

| Visible UI Element | Component | DTO / State Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Studio workspace | `StudioClient` | `initialMode` (defaults `"collage"`) | `StudioPage` | `GET /api/studio/photos` |
| Gallery Picker folder list | `StudioGalleryPickerModal` | `filteredFolders` | `useMemo` case-insensitive match | `stats.synced_folders` |
| Gallery Picker people strip | `StudioGalleryPickerModal` | `people[]` | `getCachedPeople()` / `fetchPeople()` | `GET /api/people` |
| Gallery Picker album list | `StudioGalleryPickerModal` | `albums[]` | `initialAlbums` / `fetchAlbums()` | `GET /api/albums` |
| Gallery Picker photo grid | `StudioGalleryPickerModal` | `photos[]` | `fetchAllPhotos` / `fetchPersonTimeline` | `GET /api/photos` or `/api/people/{id}` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** `ids`, `album_id`.
- **URL Rewrite:** Selecting an album inside the picker replaces `/studio` with `/collage?album_id=...` (or `/slideshow?album_id=...` if `mode === "slideshow"`).
- **Caches:**
  - `studioService.ts`: `getGlobalCache("studio:data")`, key `studio:${albumId ?? "none"}:${ids ?? "none"}`, TTL `CACHE_TTLS.photosMs` (`3_600_000 ms` / 1 hour).
  - `albumsService.ts`: `getGlobalCache("albums:list")`, TTL `CACHE_TTLS.statsIdleMs` (1 hour).
  - `statsService.ts`: dynamic `3 s` scanning / `1 hour` idle.
- **Invalidation:** `clearStudioCache()` is called on scopes `"all"`, `"photos"`, and `"albums"`.
- **PostgreSQL Materialized Views:** **None** (`mvs: []`).

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT duplicate collage/slideshow logic across `/studio`, `/collage`, and `/slideshow`:** All three routes mount the single `<StudioClient />` component.
- **Do NOT assume `/studio` renders a mode switcher toggle:** In live code `const mode: StudioMode = initialMode;` is fixed to `"collage"` on `/studio` and `/collage`, and `"slideshow"` on `/slideshow`.
- **Do NOT skip `p.is_locked = FALSE`** in `db.get_studio_photos_by_ids`.
- **Do NOT call `fetchStudioPhotos` on bare `/studio` without `ids` or `albumId`:** Guarded in SSR with `ids || albumId ? ... : Promise.resolve(null)`.

---

## 7. Extension Playbook & Source References

1. To add a Collage / Slideshow segmented toggle on `/studio`, promote `mode` from `const` to `useState<StudioMode>(initialMode)` or link between `/collage` and `/slideshow` carrying `window.location.search`.
2. See [collage-studio.md](./collage-studio.md) and [slideshow-studio.md](./slideshow-studio.md) for full canvas math and export pipelines.
3. Verify with `cd frontend && npm run lint && npx tsc --noEmit && bun x knip && npm run build`.

| File | Responsibility |
| :--- | :--- |
| [frontend/src/app/studio/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/studio/page.tsx) | SSR entrypoint forwarding `ids` and `album_id` to `<StudioClient />` |
| [frontend/src/app/studio/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/studio/loading.tsx) | Route loading boundary (`<StudioSkeleton />`) |
| [frontend/src/components/studio/StudioClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/StudioClient.tsx) | Unified client workspace (defaults `initialMode="collage"`) |
| [frontend/src/components/studio/StudioGalleryPickerModal.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/StudioGalleryPickerModal.tsx) | Infinite-scroll gallery, person, and album picker modal |
| [frontend/src/lib/studioService.ts](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/lib/studioService.ts) | SSR `React.cache` + `getGlobalCache` service |
| [backend/app/main.py:659-697](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L659-L697) | `GET /api/studio/photos` endpoint |
