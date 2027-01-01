---
name: collage-studio
description: 100% client-side HTML5 Canvas collage builder with 6 layouts, 8 social aspect ratios, 4 themes, per-slot pan/zoom/rotate/color editing, drag-to-swap, and 2400px PNG/JPEG/WebP export. Use when working on /collage, /studio, InteractiveCollageStage, collageRenderer.ts, or GET /api/studio/photos.
status: Verified
routes: ["/collage", "/studio"]
apis: ["GET /api/studio/photos"]
tables: ["photos", "synced_folders", "albums", "album_photos"]
mvs: []
last_verified: "2026-12-29"
---

# Feature: Collage Studio (`collage-studio`)

## Scope & Boundaries

- **Use when:**
  - Editing `/collage`, `/studio`, `StudioClient`, `InteractiveCollageStage`, `collageRenderer.ts`, `StudioGalleryPickerModal`, `studioService.ts`, or `types/studio.ts`.
  - Updating `GET /api/studio/photos` or `Database.get_studio_photos_by_ids`.
- **Do NOT use when:**
  - Editing video rendering, Ken Burns animations, or `MediaRecorder` export (see [slideshow-studio](../slideshow-studio/README.md)).
  - Editing album creation/persistence (see [albums-and-smart-albums](../albums-and-smart-albums/README.md)).

## A. Feature Overview & Page Docs

Collage Studio lets users assemble 1–9 photos from an Album, selection URL (`?ids=`), or the built-in `StudioGalleryPickerModal` into print- and social-ready collages rendered entirely in the browser via HTML5 Canvas. Live preview renders at `longEdge = 1200`, and exports render at `longEdge = 2400` in PNG, JPEG (`quality=0.92`), or WebP (`quality=0.92`).

- Page documentation:
  - [collage-studio.md](../../pages/collage-studio.md)
  - [studio.md](../../pages/studio.md)

## B. Complete Functionality

- **Entry Routes:** `/collage` (`initialMode="collage"`) and `/studio` (defaults `initialMode = "collage"`). Both accept `?ids=1,2,3` or `?album_id=N`.
- **Gallery Picker (`StudioGalleryPickerModal`):**
  - Infinite-scrolling photo grid (`PAGE_SIZE = 100`, `IntersectionObserver` with `rootMargin: "300px"`).
  - Left sidebar supports loading any Album (`onSelectAlbum`) or filtering by synced folder (`folderQuery` search).
  - Horizontal **Saved Faces** strip filters photos by saved person via `fetchPersonTimeline`.
  - Supports `"pick"` mode (up to `maxSelect = 9`) and `"replace"` mode (single-slot swap).
- **Interactive Stage (`InteractiveCollageStage`):**
  - 1:1 percentage-positioned DOM overlay aligned over the `1200px` canvas via `ResizeObserver`.
  - Click any slot to enter slot toolbar (`Edit`, `Replace`, `Rotate` +90°, `Reset`, `Done`).
  - In `Edit` mode: drag to pan (`panX`, `panY` clamped `[-1, 1]`), scroll wheel to zoom (`1×–3×`, step `0.1`), and adjust `Brightness` (`60–150%`), `Contrast` (`60–150%`), `Saturation` (`0–180%`).
  - Outside `Edit` mode: HTML5 drag-and-drop swaps both the photo order and per-slot `CollageSlotTransform` objects.
  - Compact `- N +` slot stepper (`1..9`) and 6 wireframe layout buttons (`Grid`, `Bento`, `Split`, `Editorial`, `Polaroid`, `Filmstrip`).
  - `9:16` Story / WhatsApp Safe-Zone overlay toggle (`14%` header zone, `18%` reply/caption zone).
- **Right Inspector (`StudioClient`):** Title/caption input, 8 aspect ratio presets with live export dimension readout, 10-slot thumbnail strip (replace/remove), 4 themes (`midnight`, `cream`, `emerald`, `white`), Spacing (`0–36px`), Corner Radius (`0–36px`), Title Footer toggle, Export Format (`PNG`, `JPEG`, `WebP`), and `Shuffle`.

## C. Business Logic & Key Formulas

- **Canvas Dimensions (`getCanvasDimensions(aspectRatio, longEdge)`):**

| Preset | Short Tag | Preview (`1200`) | Export (`2400`) | Platform Hint |
| --- | --- | --- | --- | --- |
| `1:1` | Square | `1200×1200` | `2400×2400` | Instagram Square · WhatsApp DP · LinkedIn |
| `4:5` | IG Post | `960×1200` | `1920×2400` | Instagram Portrait · Facebook · LinkedIn |
| `9:16` | Story / WA | `675×1200` | `1350×2400` | IG Story · WhatsApp Status · Reels · Shorts |
| `3:4` | IG Grid | `900×1200` | `1800×2400` | Instagram Profile Grid · Classic 3:4 |
| `2:3` | Pinterest | `800×1200` | `1600×2400` | Pinterest Pin · 4×6 Vertical Print |
| `16:9` | YouTube | `1200×675` | `2400×1350` | YouTube · Widescreen TV · X Landscape |
| `3:2` | DSLR | `1200×800` | `2400×1600` | Classic 35mm DSLR · 4×6 Print |
| `1.91:1` | Link Card | `1200×628` | `2400×1257` | IG Landscape · LinkedIn/FB Share Card |

- **Scale Factor & Padding (`computeCollageSlots`):**
  - `scale = width / 1200`
  - `pad = round(36 * scale)`
  - `footerH = showFooter && title.trim() ? round(64 * scale) : 0`
  - `gap = round(opts.gap * scale)`
  - `areaW = width - pad * 2`, `areaH = height - pad * 2 - footerH`
  - `n = clamp(count, 1, 9)`
- **Layout Slot Precedence:**
  - `bento` (`n >= 3`): left hero `56%` width (`areaW * 0.56 - gap/2`), right column stacks `min(n - 1, 4)` equal rows.
  - `split`: `min(n, 4)` full-width horizontal rows.
  - `filmstrip`: `min(n, 4)` full-height vertical columns.
  - `editorial` (`n >= 2`): top hero `58%` height (`areaH * 0.58 - gap/2`), bottom row holds `min(n - 1, 4)` equal columns.
  - `grid` / `polaroid`: `cols = (n === 1 ? 1 : n <= 4 ? 2 : 3)`, `rows = ceil(n / cols)`. Polaroid adds tilted white card frames (`[-2.2, 1.8, -1.4, 2.1, -1.7, 1.3, -2.0, 1.5, -1.1]°`), `framePad = round(12 * scale)`, `bottomPad = round(34 * scale)`.
- **Image Cover Transform (`drawImageCover`):**
  - If `abs(rotationDeg % 180) === 90`, swap target box `(w, h)`.
  - `baseScale = max(boxW / iw, boxH / ih) * max(1, zoom)`
  - `maxPanX = max(0, (drawW - boxW) / 2)`, `offsetX = panX * maxPanX` (same for Y).
- **Theme Palettes:** `midnight` (`#09090b`), `cream` (`#f5f0e6`), `emerald` (`#041c15`), `white` (`#ffffff`).
- **Backend Caps:** `GET /api/studio/photos` returns at most `40` photos (`ids` comma-separated or `album_id` lookup). `StudioClient` preloads up to `25` images in memory (`fullImageUrl`).

## D. End-to-End Execution Flow

```mermaid
flowchart LR
    A["/collage or /studio\n(?album_id= | ?ids=)"] --> B["SSR Promise.all:\nstats, albums, studioService"]
    B --> C["GET /api/studio/photos\n(max 40, is_locked=FALSE)"]
    C --> D["StudioClient\npreload HTMLImageElements\n(fullImageUrl, max 25)"]
    D --> E["InteractiveCollageStage\n1200px Canvas + DOM Overlay"]
    E --> F["User edits: layout, theme,\npan/zoom/rotate, drag-swap"]
    F --> G["Export: renderCollageCanvas\nlongEdge=2400 -> toBlob()"]
    G --> H["Browser Download\n(.png / .jpg / .webp)"]
```

## E. Key Types & Interfaces

From [studio.ts](../../../frontend/src/types/studio.ts):

```typescript
export type StudioMode = "collage" | "slideshow";
export type CollageLayout =
  | "grid"
  | "bento"
  | "split"
  | "editorial"
  | "polaroid"
  | "filmstrip";
export type StudioTheme = "midnight" | "cream" | "emerald" | "white";
export type AspectRatioPreset =
  | "1:1" | "4:5" | "9:16" | "3:4" | "2:3" | "16:9" | "3:2" | "1.91:1";
export type CollageExportFormat = "png" | "jpeg" | "webp";

export interface SlotRect {
  x: number;
  y: number;
  w: number;
  h: number;
  tiltDeg?: number;
}

export interface CollageSlotTransform {
  zoom: number;
  panX: number;
  panY: number;
  rotationDeg: number;
  brightness: number;
  contrast: number;
  saturate: number;
  fitMode?: SlideFitMode;
}

export interface StudioPhotoItem {
  photo_id: number;
  filename: string;
  width: number;
  height: number;
  taken_at: string | null;
  folder_name: string | null;
}

export interface StudioPhotosResponse {
  title: string;
  photos: StudioPhotoItem[];
}
```

## F. Frontend & Backend Implementation

- **App Routes:**
  - `frontend/src/app/collage/page.tsx` — wraps `StudioClient` (`initialMode="collage"`) in `<Suspense fallback={<CollageSkeleton />}>`.
  - `frontend/src/app/studio/page.tsx` — wraps `StudioClient` (defaults to collage mode) in `<Suspense fallback={<StudioSkeleton />}>`.
- **Components & Renderer:**
  - `frontend/src/components/studio/StudioClient.tsx`
  - `frontend/src/components/studio/InteractiveCollageStage.tsx`
  - `frontend/src/components/studio/collageRenderer.ts` (`ASPECT_RATIO_PRESETS`, `DEFAULT_SLOT_TRANSFORM`, `getCanvasDimensions`, `computeCollageSlots`, `renderCollageCanvas`)
  - `frontend/src/components/studio/StudioGalleryPickerModal.tsx`
- **Services & Cache:**
  - `frontend/src/lib/studioService.ts` — `React.cache(...)` + `getGlobalCache("studio:data", 200)` + `studio:inFlight`, TTL `CACHE_TTLS.photosMs` (1 hour). Cleared by `clearStudioCache()` on `"all"`, `"photos"`, and `"albums"` invalidation scopes.
- **Backend Endpoint:** `GET /api/studio/photos` in `backend/app/main.py` calling `db.get_album(album_id)` or `db.get_studio_photos_by_ids(parsed_ids)` (note: `db.py` defines `get_studio_photos_by_ids` three times, Python resolves to the final definition at line 5127).

## G. Database Structure & Materialized Views

**Materialized Views:** `mvs: []` — KwikPic defines **no** PostgreSQL Materialized Views. Collage Studio is stateless in the database and reads photo metadata via `GET /api/studio/photos` backed by the 1-hour `studioService.ts` RAM cache.

| Table | Relevant Columns | Notes |
| --- | --- | --- |
| `photos` | `id`, `filename`, `width`, `height`, `taken_at`, `mtime`, `folder_id`, `is_locked` | Filtered by `p.is_locked = FALSE` |
| `synced_folders` | `id`, `display_name` | Joined for `folder_name` |
| `albums` / `album_photos` | `id`, `title`, `is_smart`, `rules_json` | Loaded when `?album_id=` is passed |

## H. Edge Cases, Guardrails & Verification

- **Layout Slot Caps:** `bento` and `editorial` cap secondary slots at `4` (max `5` rendered slots even if `slotCount` is 6–9); `split` and `filmstrip` cap at `4` slots. `grid` and `polaroid` display all `1..9`.
- **Safe-Zone Guide Is Non-Exported:** The `9:16` Story/WhatsApp overlay renders as DOM elements above the canvas and is never baked into exported PNG/JPEG/WebP files.
- **CORS / Tainted Canvas Guard:** `loadImage` sets `img.crossOrigin = "anonymous"`. Images are served via same-origin Next.js proxy `/api/images/{photo_id}`.
- **Order Preservation:** `get_studio_photos_by_ids` reconstructs the exact user-specified `?ids=` order (`[by_id[pid] for pid in photo_ids if pid in by_id]`).
- **Cross-Platform Folder Labels:** `StudioGalleryPickerModal` splits folder paths with `/[/\\]/`.
- **Verification:**
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && bun x knip
  cd backend && uv run pytest tests/test_studio.py -v
  ```

## I. Source Code References

| File | Responsibility |
| --- | --- |
| `frontend/src/app/collage/page.tsx` | SSR collage route (`initialMode="collage"`) |
| `frontend/src/app/studio/page.tsx` | SSR studio route (defaults to collage) |
| `frontend/src/components/studio/StudioClient.tsx` | Shared Studio state, image preloader, inspector controls, 2400px export |
| `frontend/src/components/studio/InteractiveCollageStage.tsx` | Interactive DOM slot overlay, pan/zoom/rotate toolbar, drag-to-swap |
| `frontend/src/components/studio/collageRenderer.ts` | Aspect ratio presets, slot geometry, theme palettes, canvas drawing |
| `frontend/src/components/studio/StudioGalleryPickerModal.tsx` | Infinite-scroll gallery/album/face picker |
| `frontend/src/lib/studioService.ts` | `React.cache` + 1-hour global RAM cache |
| `frontend/src/types/studio.ts` | Shared Collage & Slideshow TypeScript types |
| `backend/app/main.py` | `GET /api/studio/photos` handler |
| `backend/app/db.py` | `get_studio_photos_by_ids` query |
| `backend/tests/test_studio.py` | Backend tests for studio photo loading & ordering |
