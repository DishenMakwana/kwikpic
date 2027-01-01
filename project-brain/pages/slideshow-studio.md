# Page Doc: Slideshow Studio (`/slideshow`)

> **Parent Feature:** [Slideshow Studio (`slideshow-studio`)](../features/slideshow-studio/README.md) · **Last Verified:** 2026-12-29

---

## 1. Route, Entrypoint & Implemented Features

| Property | Value |
| :--- | :--- |
| **URL Route** | `/slideshow` |
| **Entrypoint File** | [frontend/src/app/slideshow/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/slideshow/page.tsx) |
| **Dynamic Mode** | `export const dynamic = "force-dynamic";` |
| **Loading Skeleton** | [frontend/src/app/slideshow/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/slideshow/loading.tsx) -> `<SlideshowSkeleton />` (also `<Suspense fallback={<SlideshowSkeleton />}>`) |
| **URL Search Params** | `ids` (comma-separated photo IDs, max 40 backend / 25 rendered slides), `album_id` (positive integer) |
| **Primary Client View** | [StudioClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/StudioClient.tsx) (`initialMode="slideshow"`) + [InteractiveSlideshowStage.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/InteractiveSlideshowStage.tsx) |
| **SSR Parallel Fetch** | `Promise.all([getLibraryStats(), getAlbumsList(), ids \|\| albumId ? fetchStudioPhotos({ ids, albumId }) : Promise.resolve(null)])` |

**Concrete Implemented Features:**
- Real-time `requestAnimationFrame` Canvas 2D slideshow preview (`960 px` long edge) and **100% local `MediaRecorder` video export** (`canvas.captureStream(30)`).
- Export resolutions: **1080p Full HD** (`longEdge: 1920`, `8 Mbps`) and **720p Fast** (`longEdge: 1280`, `5 Mbps`).
- Automatic codec negotiation: prefers `video/webm;codecs=vp9`, falls back to `video/webm`, then `video/mp4`.
- **8 Aspect Ratio Presets** (`1:1`, `4:5`, `9:16` with Story/Reels/WA safe zone, `3:4`, `2:3`, `16:9`, `3:2`, `1.91:1`).
- **Slide Duration** (`2..6 s`, step `0.5 s`), **Transitions** (`crossfade` / `cut`), **Ken Burns** slow zoom + alternating horizontal pan, **Captions** (gradient title + formatted capture date).
- **3 Framing (Fit) Modes** globally or per-slide override: `cover` (Fill Frame), `contain-blur` (blurred darkened backdrop + contained photo), and `contain-dark` (solid `#09090b` letterbox).
- Interactive filmstrip (up to `25` slides): drag-to-reorder slides (swapping transforms too), click any thumbnail to pause and edit zoom (`1..3×`), brightness/contrast/saturation, rotation (`+90°`), framing override, or replace slide.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
  subgraph BE["FastAPI Backend"]
    API["GET /api/studio/photos?ids=... | album_id=..."]
    IMG["GET /api/images/{id}"]
  end

  subgraph SSR["Next.js SSR (slideshow/page.tsx)"]
    SVC["studioService.fetchStudioPhotos()"]
    ALB["albumsService.getAlbumsList()"]
    ST["statsService.getLibraryStats()"]
  end

  subgraph UI["Browser Slideshow & Video Pipeline"]
    CLIENT["StudioClient.tsx (initialMode='slideshow')"]
    STAGE["InteractiveSlideshowStage.tsx (rAF 960px)"]
    DRAW["slideshowRenderer.drawSlideshowFrame()"]
    EXP["exportSlideshowVideo() -> canvas.captureStream(30) -> MediaRecorder"]
    DL["Blob download (.webm / .mp4)"]
  end

  API --> SVC --> CLIENT
  ALB --> CLIENT
  ST --> CLIENT
  CLIENT -->|"preload up to 25"| IMG
  CLIENT --> STAGE --> DRAW
  CLIENT -->|"Export Video"| EXP --> DRAW
  EXP --> DL
```

---

## 3. Function-by-Function Deep Walkthroughs

### 3.1 `drawTransformedImage` (`slideshowRenderer.ts`)
- **Source:** [frontend/src/components/studio/slideshowRenderer.ts:13](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/slideshowRenderer.ts#L13)
- **Ken Burns Formula:**
  - `kbZoom = kenBurns ? 1.0 + 0.08 * progress : 1.0`
  - `dir = slideIdx % 2 === 0 ? 1 : -1`
  - `kbPanX = kenBurns ? dir * 18 * (progress - 0.5) : 0` (alternates drift direction on even/odd slides)
- **Fit Modes:**
  - `contain-blur`: draws background layer scaled `max(w/effW, h/effH) * 1.12` with `ctx.filter = "blur(26px) brightness(0.45)"`, then foreground layer scaled by `min(...)`.
  - `contain-dark`: foreground scaled by `min(...)` over `#09090b`.
  - `cover`: foreground scaled by `max(...)`.
- Applies rotation (`swapping` `effW`/`effH` at `±90°`/`±270°`), user `zoom`, `panX`/`panY`, and brightness/contrast/saturate CSS filter string.

### 3.2 `drawSlideshowFrame`
- **Source:** [frontend/src/components/studio/slideshowRenderer.ts:81](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/slideshowRenderer.ts#L81)
- When `activeSlideIndex` is provided (editing a paused slide), locks `slideProgress = 0.5` with zero crossfade.
- Otherwise computes:
  - `dur = Math.max(1.5, secondsPerSlide)`
  - `t = elapsedSec % (dur * images.length)`
  - `idx = floor(t / dur) % images.length`
  - `slideProgress = (t % dur) / dur`
  - `fadeSec = transition === "crossfade" ? Math.min(0.6, dur * 0.25) : 0`
  - When `slideProgress > 1 - fadeRatio`, crossfades `images[idx]` (`alpha = 1 - blend`) and `images[(idx + 1) % n]` (`alpha = blend`).
- Caption bar draws linear gradient from `0.72 * height` (`transparent`) to bottom (`rgba(0,0,0,0.72)`), title text, and `en-US` formatted `taken_at` date.

### 3.3 `exportSlideshowVideo`
- **Source:** [frontend/src/components/studio/slideshowRenderer.ts:206](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/slideshowRenderer.ts#L206)
- Creates offscreen canvas (`longEdge = 1920` for `1080p`, `1280` for `720p`), attaches `canvas.captureStream(30)`, creates `MediaRecorder` (`8_000_000 bps` for `1080p`, `5_000_000 bps` for `720p`), starts with `250 ms` chunk timeslice, drives frames in real time via `requestAnimationFrame` until `elapsedMs >= max(1.5, secondsPerSlide) * images.length * 1000`, stops recorder, resolves `{ blob, ext }`.

---

## 4. UI-to-Code Lineage Matrix

| Visible UI Element | Component | DTO / State Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Live slideshow canvas | `InteractiveSlideshowStage` | `orderedImages` (max 25), `elapsed` | `drawSlideshowFrame` (`longEdge: 960`) | `GET /api/images/{id}` |
| Filmstrip thumbnails | `InteractiveSlideshowStage` | `photos.slice(0, 25)` | `thumbnailUrl(photo_id)` | `GET /api/thumbnails/{id}` |
| Total duration caption | `InteractiveSlideshowStage` | `photos.length * secondsPerSlide` | Inline render formula | Client state |
| Framing override buttons | `InteractiveSlideshowStage` | `slotTransforms[i].fitMode` | `updateActiveTransform` | Client state |
| Resolution label | `StudioClient` | `videoResolution` (`1080p`/`720p`) | `getCanvasDimensions(aspectRatio, 1920\|1280)` | Renderer helper |
| Export progress button | `StudioClient` | `exportPct` (`0..100`) | `exportSlideshowVideo` `onProgress` | `MediaRecorder` loop |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** `ids`, `album_id`. Selecting an album inside `<StudioGalleryPickerModal />` calls `router.replace("/slideshow?album_id=${albumId}", { scroll: false })`.
- **Caching:** Uses `studioService.ts` (`getGlobalCache("studio:data")`, TTL `CACHE_TTLS.photosMs` = 1 hour) and in-component `imagesCacheRef`.
- **PostgreSQL Materialized Views:** **None** (`mvs: []`).

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT remove the 25-photo slice** without monitoring memory: `StudioClient` preloads full-resolution `HTMLImageElement` objects in RAM, and `exportSlideshowVideo` runs in real time (`25 * 6s = 150s` worst case).
- **Do NOT assume `video/webm;codecs=vp9` is supported everywhere (e.g., Safari):** Keep the 3-tier `MediaRecorder.isTypeSupported` fallback (`vp9 -> webm -> mp4`).
- **Do NOT run `exportSlideshowVideo` in a background tab expecting smooth fps:** Because it uses `requestAnimationFrame`, browser tab throttling slows frame emission.
- **Note `default` `maxSelect` in `<StudioGalleryPickerModal />`:** In `StudioClient.tsx`, `maxSelect={9}` is currently passed for both collage and slideshow modes when picking from Gallery (albums can load up to 40 photos).

---

## 7. Extension Playbook & Source References

1. To increase gallery picker cap in slideshow mode, pass `maxSelect={mode === "slideshow" ? 25 : 9}` to `<StudioGalleryPickerModal />` in `StudioClient.tsx`.
2. To add background audio export, attach an `AudioContext` `MediaStreamAudioDestinationNode` track onto `stream` before instantiating `MediaRecorder`.
3. Verify with `cd frontend && npm run lint && npx tsc --noEmit && bun x knip && npm run build`.

| File | Responsibility |
| :--- | :--- |
| [frontend/src/app/slideshow/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/slideshow/page.tsx) | SSR entrypoint rendering `<StudioClient initialMode="slideshow" />` |
| [frontend/src/app/slideshow/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/slideshow/loading.tsx) | Route loading boundary (`<SlideshowSkeleton />`) |
| [frontend/src/components/studio/StudioClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/StudioClient.tsx) | Shared studio state, controls sidebar, export trigger |
| [frontend/src/components/studio/InteractiveSlideshowStage.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/InteractiveSlideshowStage.tsx) | Live rAF stage, filmstrip reorder, per-slide transform & framing editor |
| [frontend/src/components/studio/slideshowRenderer.ts](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/studio/slideshowRenderer.ts) | Ken Burns, crossfade, `contain-blur`, `MediaRecorder` exporter |
| [frontend/src/lib/studioService.ts](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/lib/studioService.ts) | SSR cache service for `/api/studio/photos` |
