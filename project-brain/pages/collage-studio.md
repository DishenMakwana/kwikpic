# Page Doc: Collage Studio (`/collage`)

> **Parent Feature:** [Collage Studio (`collage-studio`)](../features/collage-studio/README.md) · **Last Verified:** 2026-12-29

---

## 1. Route, Entrypoint & Implemented Features

| Property | Value |
| :--- | :--- |
| **URL Route** | `/collage` |
| **Entrypoint File** | [frontend/src/app/collage/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/collage/page.tsx) |
| **Dynamic Mode** | `export const dynamic = "force-dynamic";` |
| **Loading Skeleton** | [frontend/src/app/collage/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/collage/loading.tsx) -> `<CollageSkeleton />` (also `<Suspense fallback={<CollageSkeleton />}>`) |
| **URL Search Params** | `ids` (comma-separated photo IDs, max 40 backend / 9 active slots), `album_id` (positive integer) |
| **Primary Client View** | [StudioClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/StudioClient.tsx) (`initialMode="collage"`) + [InteractiveCollageStage.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/InteractiveCollageStage.tsx) |
| **SSR Parallel Fetch** | `Promise.all([getLibraryStats(), getAlbumsList(), ids \|\| albumId ? fetchStudioPhotos({ ids, albumId }) : Promise.resolve(null)])` |

**Concrete Implemented Features:**
- **100% local browser HTML5 Canvas 2D renderer** (`collageRenderer.ts`) with live `1200 px` preview stage and **`2400 px` long-edge export**.
- **6 Collage Layouts:** `grid`, `bento`, `split`, `editorial`, `polaroid` (tilted white frames with drop shadows), and `filmstrip`.
- **8 Aspect Ratio Presets:** `1:1`, `4:5`, `9:16` (with toggleable Story/WA Safe-Zone overlay), `3:4`, `2:3`, `16:9`, `3:2`, `1.91:1`.
- **4 Studio Themes:** `midnight`, `cream`, `emerald`, `white`.
- Interactive slot controls (`1..9` active slots via `- N +` stepper): drag-and-drop slot swap, click-to-select dimming, Edit mode (drag-to-pan, scroll-to-zoom `1.0x..3.0x`, brightness `60..150%`, contrast `60..150%`, saturation `0..180%`), Replace from Gallery (`<StudioGalleryPickerModal />`), Rotate (`+90°`), Reset.
- Spacing (`0..36 px`), Corner Radius (`0..36 px`), Title Footer toggle, Shuffle, and export in **PNG** (lossless), **JPEG** (`quality=0.92`), or **WebP** (`quality=0.92`).

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
  subgraph PG["PostgreSQL"]
    PHOTOS["photos (is_locked = FALSE)"]
    ALB["albums + album_photos"]
  end

  subgraph BE["FastAPI Backend"]
    API["GET /api/studio/photos?ids=... | album_id=..."]
    IMG["GET /api/images/{id}"]
  end

  subgraph SSR["Next.js SSR (collage/page.tsx)"]
    SVC["studioService.fetchStudioPhotos()"]
    ALB_SVC["albumsService.getAlbumsList()"]
    ST_SVC["statsService.getLibraryStats()"]
  end

  subgraph UI["Browser Canvas Pipeline"]
    CLIENT["StudioClient.tsx (initialMode='collage')"]
    PICKER["StudioGalleryPickerModal.tsx"]
    STAGE["InteractiveCollageStage.tsx (1200px live)"]
    REND["collageRenderer.ts (computeCollageSlots + renderCollageCanvas)"]
    EXP["Offscreen 2400px Canvas -> toBlob(png|jpeg|webp)"]
  end

  PHOTOS --> API
  ALB --> API
  API --> SVC --> CLIENT
  ALB_SVC --> CLIENT
  ST_SVC --> CLIENT
  CLIENT -->|"preload HTMLImageElement"| IMG
  CLIENT --> PICKER -->|"onConfirmPick / onSelectAlbum"| CLIENT
  CLIENT --> STAGE --> REND
  CLIENT -->|"Download"| EXP
```

---

## 3. Function-by-Function Deep Walkthroughs

### 3.1 `get_studio_photos_endpoint` & `db.get_studio_photos_by_ids`
- **Sources:** [backend/app/main.py:659](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L659), [backend/app/db.py:5127](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/db.py#L5127)
- **Precedence:** If `album_id` is supplied, loads `db.get_album(album_id)` and returns `photos[:40]` with album title. Otherwise parses comma-separated positive integer `ids` (deduplicated, capped at `40`) and preserves input order via `{by_id[pid] for pid in photo_ids if pid in by_id}` with `p.is_locked = FALSE`. Returns empty list if neither param is set.

### 3.2 `getCanvasDimensions`
- **Source:** [frontend/src/components/studio/collageRenderer.ts:95](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/collageRenderer.ts#L95)
- Scales dimensions from `longEdge` (`1200` preview / `2400` export): `4:5` -> `(0.8*L, L)`, `9:16` -> `(9L/16, L)`, `3:4` -> `(3L/4, L)`, `2:3` -> `(2L/3, L)`, `16:9` -> `(L, 9L/16)`, `3:2` -> `(L, 2L/3)`, `1.91:1` -> `(L, L/1.91)`, `1:1` -> `(L, L)`.

### 3.3 `computeCollageSlots`
- **Source:** [frontend/src/components/studio/collageRenderer.ts:183](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/collageRenderer.ts#L183)
- **Layout Math (`scale = width / 1200`, `pad = round(36*scale)`, `footerH = showFooter && title.trim() ? round(64*scale) : 0`, `n = clamp(count, 1, 9)`):**
  - **`bento` (`n >= 3`):** Left hero column `0.56 * areaW - gap/2`, right column stacks `min(n - 1, 4)` equal cells (caps total slots at 5).
  - **`split`:** Horizontal rows stacked vertically, `rows = min(n, 4)`.
  - **`filmstrip`:** Vertical columns side-by-side, `cols = min(n, 4)`.
  - **`editorial` (`n >= 2`):** Top hero banner `0.58 * areaH - gap/2`, bottom row splits `min(n - 1, 4)` columns.
  - **`grid` / `polaroid`:** `cols = n === 1 ? 1 : n <= 4 ? 2 : 3`, `rows = ceil(n / cols)`. Polaroid assigns deterministic tilt angles `[-2.2, 1.8, -1.4, 2.1, -1.7, 1.3, -2.0, 1.5, -1.1]`.

### 3.4 `renderCollageCanvas` & `drawImageCover`
- **Source:** [frontend/src/components/studio/collageRenderer.ts:278](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/collageRenderer.ts#L278)
- Fills canvas with `THEME_PALETTES[theme].bg` (`midnight #09090b`, `cream #f5f0e6`, `emerald #041c15`, `white #ffffff`).
- For each slot, applies rounded-rect clipping, CSS filter string `brightness(%) contrast(%) saturate(%)`, rotation around slot center (swapping `boxW`/`boxH` when `|rotationDeg % 180| === 90`), cover scaling multiplied by `max(1, zoom)`, and pan clamped to `maxPanX / maxPanY`.
- Polaroid draws white outer frame (`framePad = 12*scale`, `bottomPad = 34*scale`) with drop shadow (`rgba(0,0,0,0.45)`).
- Footer draws left-aligned `title` and right-aligned `KwikPic Studio · {images.length} photos`.

---

## 4. UI-to-Code Lineage Matrix

| Visible UI Element | Component | DTO / State Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Live collage canvas | `InteractiveCollageStage` | `orderedImages`, `slotTransforms` | `renderCollageCanvas(..., longEdge: 1200)` | `GET /api/images/{id}` |
| Slot drag/click hitboxes | `InteractiveCollageStage` | `slots[]` (`%` coordinates) | `computeCollageSlots` | Layout math |
| 9:16 Safe-Zone guides | `InteractiveCollageStage` | `showSafeZone` (`14%` top / `18%` bottom) | Conditional CSS overlay | Client state |
| Slot stepper (`- N +`) | `InteractiveCollageStage` | `slotCount` (`1..min(9, photos.length)`) | `onChangeSlotCount` | Client state |
| Active photos thumbnail tray | `StudioClient` | `photos.slice(0, 10)` | `thumbnailUrl(photo_id)` | `GET /api/thumbnails/{id}` |
| Aspect ratio resolution label | `StudioClient` | `aspectRatio` | `getCanvasDimensions(aspectRatio, 2400)` | Renderer helper |
| Download button | `StudioClient` | `exportFormat` (`png/jpeg/webp`) | `exportCanvas.toBlob(mime, 0.92)` | Local Canvas export |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** `ids` and `album_id`. Loading an album from `<StudioGalleryPickerModal />` calls `router.replace("/collage?album_id=${albumId}", { scroll: false })` (removing `ids`).
- **In-Memory Image Cache:** `StudioClient` caches decoded `HTMLImageElement` objects in `imagesCacheRef.current` across shuffles, swaps, and layout tweaks so images are fetched only once per session.
- **SSR / Global Cache:** `studioService.ts` caches `GET /api/studio/photos` in `getGlobalCache("studio:data")` with `CACHE_TTLS.photosMs` (`3_600_000 ms` / 1 hour). Cleared by `clearStudioCache()` on `"all"`, `"photos"`, and `"albums"` invalidations.
- **PostgreSQL Materialized Views:** **None** (`mvs: []`).

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT export using the preview `<canvas>`:** Always create an offscreen canvas with `longEdge: 2400` so exported collages stay sharp regardless of viewport size.
- **Do NOT omit `img.crossOrigin = "anonymous"`:** Required for `canvas.toBlob()` to avoid tainted-canvas errors if served across origins.
- **Do NOT swap photos without swapping `slotTransforms`:** `handleSwapSlots` swaps both array positions and their pan/zoom/filter transforms so per-photo edits travel with the photo.
- **Do NOT skip `p.is_locked = FALSE`** in `db.get_studio_photos_by_ids`.
- **Note live slot cap:** `bento` caps right stack at `4` (max 5 visible slots even when `slotCount > 5`), and `split`/`filmstrip` cap at `4`.

---

## 7. Extension Playbook & Source References

1. To add a new collage layout (e.g., `magazine`), extend `CollageLayout` in `frontend/src/types/studio.ts`, add its geometry branch in `computeCollageSlots`, and add a wireframe SVG + entry in `LAYOUT_OPTIONS` in `InteractiveCollageStage.tsx`.
2. To raise the max photo count beyond 9, update `Math.min(9, ...)` in `StudioClient.tsx`, `InteractiveCollageStage.tsx`, and `computeCollageSlots`.
3. Verify with `cd frontend && npm run lint && npx tsc --noEmit && bun x knip && npm run build`.

| File | Responsibility |
| :--- | :--- |
| [frontend/src/app/collage/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/collage/page.tsx) | SSR entrypoint rendering `<StudioClient initialMode="collage" />` |
| [frontend/src/app/collage/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/collage/loading.tsx) | Route loading boundary (`<CollageSkeleton />`) |
| [frontend/src/components/studio/StudioClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/StudioClient.tsx) | Shared Studio workspace, controls sidebar, image preloader, 2400px export |
| [frontend/src/components/studio/InteractiveCollageStage.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/InteractiveCollageStage.tsx) | Slot hitboxes, drag-swap, pan/zoom/color editor, layout strip |
| [frontend/src/components/studio/collageRenderer.ts](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/collageRenderer.ts) | Pure Canvas 2D geometry, presets, cover crop, Polaroid & footer rendering |
| [frontend/src/lib/studioService.ts](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/lib/studioService.ts) | SSR `React.cache` + `getGlobalCache("studio:data")` service |
| [backend/app/main.py:659-697](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L659-L697) | `GET /api/studio/photos` endpoint |
