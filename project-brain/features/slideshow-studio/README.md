---
name: slideshow-studio
description: 100% client-side HTML5 Canvas + MediaRecorder slideshow video creator with Ken Burns motion, crossfade/cut transitions, framing modes (cover, contain-blur, contain-dark), per-slide editing, drag-to-reorder filmstrip, and 720p/1080p WebM/MP4 export. Use when working on /slideshow, /studio, InteractiveSlideshowStage, or slideshowRenderer.ts.
status: Verified
routes: ["/slideshow", "/studio"]
apis: ["GET /api/studio/photos"]
tables: ["photos", "synced_folders", "albums", "album_photos"]
mvs: []
last_verified: "2026-12-29"
---

# Feature: Slideshow Studio (`slideshow-studio`)

## Scope & Boundaries

- **Use when:**
  - Editing `/slideshow`, `InteractiveSlideshowStage`, `slideshowRenderer.ts`, or slideshow controls inside `StudioClient`.
  - Modifying `MediaRecorder` codec negotiation, bitrate, resolution presets (`720p`/`1080p`), Ken Burns math, crossfade timing, or `SlideFitMode` rendering.
- **Do NOT use when:**
  - Editing static collage layouts or PNG/JPEG/WebP export (see [collage-studio](../collage-studio/README.md)).
  - Editing daily automated story playback (see [memories](../memories/README.md)).

## A. Feature Overview & Page Docs

Slideshow Studio turns up to 25 selected or album photos into a smooth 30fps video rendered locally in the browser using HTML5 Canvas (`canvas.captureStream(30)`) and `MediaRecorder`. Users can adjust duration, transitions, Ken Burns motion, framing mode, captions, and per-slide pan/zoom/rotation/color before downloading a `720p` or `1080p` `.webm` (VP9) or `.mp4` video.

- Page documentation:
  - [slideshow-studio.md](../../pages/slideshow-studio.md)
  - [studio.md](../../pages/studio.md)

## B. Complete Functionality

- **Entry Routes:** `/slideshow` (`initialMode="slideshow"`) and shared `/studio` (defaults to `"collage"` mode; `/slideshow` forces slideshow mode). Accepts `?ids=` and `?album_id=`.
- **Interactive Preview Stage (`InteractiveSlideshowStage`):**
  - Renders live 60fps `requestAnimationFrame` preview at `longEdge = 960`, resized responsively via `ResizeObserver`.
  - Shows a horizontal filmstrip of up to `25` slides with HTML5 drag-to-reorder (`onSwapSlides` swaps both photos and `slotTransforms`).
  - Clicking a slide pauses playback on that exact frame (`activeSlideIndex = selectedSlide`) and opens the per-slide editor: `Zoom` (`1×–3×`, step `0.1`), `Brightness` (`60–150%`), `Contrast` (`60–150%`), `Saturation` (`0–180%`), per-slide `Framing` override (`Default`, `Fill Frame`, `Fit + Blur`, `Fit Dark`), `Rotate` (+90°), `Replace`, `Reset`, and `Done`.
  - Pointer drag pans (`panX`, `panY` clamped `[-1, 1]`) and wheel scrolls zoom (`1×–3×`) directly on the canvas when editing a slide.
  - `9:16` Story / Reels / WA Safe-Zone guide overlay (`14%` top, `18%` bottom).
- **Right Controls (`StudioClient`):**
  - Title/Caption, 8 aspect ratio presets (`getCanvasDimensions` shared with `collageRenderer.ts`), Slide Duration (`2–6s`, step `0.5s`, default `3s`), Transition (`crossfade` / `cut`), Default Image Framing (`cover` / `contain-blur` / `contain-dark`), Export Quality (`1080p Full HD` / `720p Fast`), `Ken Burns Zoom` toggle, and `Show Captions` toggle.
- **Video Export (`exportSlideshowVideo`):** Streams frames into `MediaRecorder` at `30fps` with `250ms` chunks, reporting live percentage progress (`Rendering {pct}%`) in the top bar before triggering browser download.

## C. Business Logic & Key Formulas

- **Frame Timeline & Crossfade (`drawSlideshowFrame`):**
  - `dur = max(1.5, secondsPerSlide)`
  - `totalSec = dur * images.length`
  - `t = ((elapsedSec % totalSec) + totalSec) % totalSec`
  - `idx = floor(t / dur) % images.length`, `slideProgress = (t % dur) / dur`
  - `fadeSec = transition === "crossfade" ? min(0.6, dur * 0.25) : 0`, `fadeRatio = fadeSec / dur`
  - When `fadeRatio > 0 && slideProgress > 1 - fadeRatio && images.length > 1`:
    - `blend = (slideProgress - (1 - fadeRatio)) / fadeRatio`
    - Current frame drawn at `alpha = 1 - blend`; next frame drawn at `alpha = blend`, `progress = blend * fadeRatio`.
- **Ken Burns Motion (`drawTransformedImage`):**
  - `kbZoom = kenBurns ? 1.0 + 0.08 * progress : 1.0`
  - `dir = slideIdx % 2 === 0 ? 1 : -1`
  - `kbPanX = kenBurns ? dir * 18 * (progress - 0.5) : 0`
- **Framing Modes (`SlideFitMode`):**
  - `cover`: `baseScale = max(width / effW, height / effH)` (fills canvas, crops overflow).
  - `contain-dark`: `baseScale = min(width / effW, height / effH)` on `#09090b` canvas.
  - `contain-blur`: draws a blurred background pass (`bgScale = max(width / effW, height / effH) * 1.12`, `ctx.filter = "blur(26px) brightness(0.45)"`), then draws the sharp foreground using `min(...)`.
- **Rotation Dimension Swap:** `swapped = abs(rotationDeg) === 90 || abs(rotationDeg) === 270`; swaps `(effW, effH)`.
- **Pan Bounds:** `maxPanX = max(width * 0.45, (effW * totalScale - width) / 2)`, `offsetX = transform.panX * maxPanX + kbPanX`.
- **Caption Overlay:** Bottom linear gradient from `height * 0.72` (`rgba(0,0,0,0)`) to `height` (`rgba(0,0,0,0.72)`), scaled by `width / 1280`, showing `title || photo.folder_name || "KwikPic"` and formatted `taken_at` date (`en-US`).
- **Export Codec & Bitrate Negotiation (`exportSlideshowVideo`):**
  - Resolution: `"1080p"` -> `longEdge = 1920`, `8_000_000` bps; `"720p"` -> `longEdge = 1280`, `5_000_000` bps.
  - MIME fallback order: `video/webm;codecs=vp9` -> `video/webm` -> `video/mp4`.
  - Capture: `canvas.captureStream(30)`, `recorder.start(250)`.
  - File extension: `mime.includes("mp4") ? "mp4" : "webm"`.

## D. End-to-End Execution Flow

```mermaid
sequenceDiagram
    participant U as User / Browser
    participant SSR as app/slideshow/page.tsx
    participant SC as StudioClient
    participant Stage as InteractiveSlideshowStage
    participant Ren as slideshowRenderer.ts
    participant API as FastAPI main.py

    U->>SSR: Navigate to /slideshow?album_id=...
    SSR->>API: Promise.all([stats, albums, studioService])
    API-->>SSR: StudioPhotosResponse (max 40, is_locked=FALSE)
    SSR-->>SC: Hydrate initialMode="slideshow"
    SC->>SC: Preload HTMLImageElements (max 25, fullImageUrl)
    SC->>Stage: Render live 960px canvas preview (rAF loop)
    U->>Stage: Edit slide / reorder filmstrip / configure settings
    U->>SC: Click Export Video
    SC->>Ren: exportSlideshowVideo(images, photos, opts)
    Ren->>Ren: captureStream(30) + MediaRecorder (250ms chunks)
    loop Every animation frame until totalDurationMs
        Ren->>Ren: drawSlideshowFrame(...) & report onProgress(%)
    end
    Ren-->>SC: { blob, ext } (.webm or .mp4)
    SC->>U: Trigger browser download
```

## E. Key Types & Interfaces

From [studio.ts](../../../frontend/src/types/studio.ts):

```typescript
export type SlideshowTransition = "crossfade" | "cut";
export type SlideFitMode = "cover" | "contain-blur" | "contain-dark";
export type VideoResolutionPreset = "720p" | "1080p";

export interface InteractiveSlideshowStageProps {
  photos: StudioPhotoItem[];
  imagesById: Record<number, HTMLImageElement>;
  aspectRatio: AspectRatioPreset;
  secondsPerSlide: number;
  transition: SlideshowTransition;
  kenBurns: boolean;
  showCaptions: boolean;
  showSafeZone?: boolean;
  title: string;
  playing: boolean;
  onTogglePlaying: () => void;
  defaultFitMode: SlideFitMode;
  slotTransforms: Record<number, CollageSlotTransform>;
  onChangeSlotTransform: (
    slideIndex: number,
    next: CollageSlotTransform
  ) => void;
  onSwapSlides: (fromIndex: number, toIndex: number) => void;
  onRequestReplaceSlide: (slideIndex: number) => void;
  onOpenGalleryPicker: () => void;
}
```

## F. Frontend & Backend Implementation

- **App Routes:**
  - `frontend/src/app/slideshow/page.tsx` — wraps `StudioClient` (`initialMode="slideshow"`) in `<Suspense fallback={<SlideshowSkeleton />}>`.
  - `frontend/src/app/studio/page.tsx` — shared Studio entrypoint (defaults to collage mode).
- **Components & Renderer:**
  - `frontend/src/components/studio/StudioClient.tsx`
  - `frontend/src/components/studio/InteractiveSlideshowStage.tsx`
  - `frontend/src/components/studio/slideshowRenderer.ts` (`drawSlideshowFrame`, `exportSlideshowVideo`)
  - `frontend/src/components/studio/collageRenderer.ts` (reuses `DEFAULT_SLOT_TRANSFORM` and `getCanvasDimensions`)
  - `frontend/src/components/studio/StudioGalleryPickerModal.tsx`
- **Service & Cache:** `frontend/src/lib/studioService.ts` (`React.cache` + 1-hour global RAM cache, cleared on `"all"`, `"photos"`, `"albums"`).
- **Backend Endpoint:** `GET /api/studio/photos` (`backend/app/main.py` -> `db.get_studio_photos_by_ids` / `db.get_album`).

## G. Database Structure & Materialized Views

**Materialized Views:** `mvs: []` — KwikPic defines **no** PostgreSQL Materialized Views. Slideshow Studio stores no projects in PostgreSQL; all rendering and video encoding occur in the browser.

| Table | Relevant Columns | Notes |
| --- | --- | --- |
| `photos` | `id`, `filename`, `width`, `height`, `taken_at`, `mtime`, `folder_id`, `is_locked` | Guarded by `p.is_locked = FALSE` |
| `synced_folders` | `id`, `display_name` | Fallback caption when `title` is empty |
| `albums` / `album_photos` | `id`, `title`, `is_smart`, `rules_json` | Source when `?album_id=` is specified |

## H. Edge Cases, Guardrails & Verification

- **Tab Visibility & Real-Time Export:** `exportSlideshowVideo` drives recording via `requestAnimationFrame` and `performance.now()`. If the user switches away from the browser tab during export, browsers throttle `rAF` and video timing may drop frames.
- **25-Slide Active Cap:** While `GET /api/studio/photos` returns up to `40` photos, `StudioClient` and `InteractiveSlideshowStage` slice active preloaded/filmstrip slides to `25`.
- **Single-Slide Export:** Crossfade is skipped cleanly when `images.length <= 1`.
- **No Server FFmpeg Dependency:** Video encoding relies strictly on browser `MediaRecorder` support (`vp9` WebM preferred, falling back to generic WebM or MP4 on Safari).
- **Safe-Zone Overlay:** DOM-only guide for `9:16`; never rendered onto the recorded canvas.
- **Verification:**
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && bun x knip
  cd backend && uv run pytest tests/test_studio.py -v
  ```

## I. Source Code References

| File | Responsibility |
| --- | --- |
| `frontend/src/app/slideshow/page.tsx` | SSR slideshow route (`initialMode="slideshow"`) |
| `frontend/src/app/studio/page.tsx` | Shared SSR studio route |
| `frontend/src/components/studio/StudioClient.tsx` | Shared state, image preload, inspector controls, video export trigger |
| `frontend/src/components/studio/InteractiveSlideshowStage.tsx` | Live `rAF` preview, drag-to-reorder filmstrip, per-slide edit bar |
| `frontend/src/components/studio/slideshowRenderer.ts` | Frame composition, Ken Burns, blur background, `MediaRecorder` export |
| `frontend/src/components/studio/collageRenderer.ts` | Shared `DEFAULT_SLOT_TRANSFORM` and `getCanvasDimensions` |
| `frontend/src/components/studio/StudioGalleryPickerModal.tsx` | Infinite-scroll photo/album/face picker |
| `frontend/src/lib/studioService.ts` | `React.cache` + 1-hour global RAM cache |
| `frontend/src/types/studio.ts` | Slideshow & Studio TypeScript interfaces |
| `backend/app/main.py` | `GET /api/studio/photos` handler |
| `backend/tests/test_studio.py` | Studio API tests |
