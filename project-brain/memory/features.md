# KwikPic Features — Page-Level Summary

> Concise summary of all **15** features across **22** routes. For deep implementation specs, formulas, diagrams, and TypeScript interfaces, see [`project-brain/features/index.md`](../features/index.md) and [`project-brain/pages/`](../pages/).

---

## 1. AI Face Search (`/`)
- Inputs: drag/drop upload, browser camera (`CameraCaptureModal`), or `/?face_id=<id>` (direct 512-D Postgres embedding lookup via `activeFaceId`).
- Detection: InsightFace `antelopev2` (`CoreMLExecutionProvider` → `CPUExecutionProvider`), `1600×1600` + `2×2` tiled detection (`det_thresh=0.35`).
- Matching: hybrid precomputed `person_photo_matches` + vectorized NumPy (`matrix @ q`), multi-face intersection (`All Faces`), `.heic`/`.dng` conversion via `POST /api/preview` (`sips` on macOS).

## 2. Gallery & Hybrid Semantic Search (`/photos`, `/favorites`)
- SQL-paginated (`200`/page, infinite scroll) via `GET /api/photos` with `sort=date|size`, `order=desc|asc`, folder dropdown, `storage=internal|external`.
- Hybrid search (`GET /api/search/semantic`): local ONNX CLIP (`Xenova/clip-vit-base-patch32`), 2-template prompt ensemble (`0.45` raw + `0.55` `"a photo of ..."`, LRU 128), mean-centering (`alpha=0.25`), adaptive z-score cutoff (`z=2.2`, top-gap `0.045`), RRF (`k=60`) fusing semantic hits with `photo_ocr` FTS, filename, and folder hits.
- Backfill: `/api/search/semantic/status`, `/api/search/semantic/backfill`, `/api/search/semantic/cancel`.
- Batch dock (`SelectionDock` + `usePhotoActions`): Favorite, ZIP download (`POST /api/photos/download-zip`), Add to Album, Open in Studio, Delete to Trash (`send2trash`, skips offline external files).

## 3. Explore Scenes & Things (`/explore`, `/explore/[slug]`)
- Zero-shot CLIP classification across **12 exact slugs**: `weddings`, `portraits`, `nature`, `architecture`, `night`, `food`, `flowers`, `beach-water`, `vehicles`, `pets`, `festivals`, `travel`.
- Detail view (`/explore/[slug]`): infinite scroll, `folder`, `threshold`, `sort=relevance|date|size`, `order=desc|asc`, `SelectionDock`, and cache invalidation on delete.

## 4. Best Shots (`/best-shots`)
- Aesthetic CLIP contrast (positive vs negative prompts, p5–p95 normalized) + face quality, blur, resolution, and favorite bonuses (`best_shots.py`).
- API & URL params: `folder` (`folder_id`), `tier` (`top10|top25|score75|all`), `focus` (`all|people|scenic`), `sort` (`score|date|size`), `order` (`desc|asc`). Cached 300s in backend.

## 5. People, Groups & Face Clustering (`/people`, `/people/[id]`)
- Directory: saved people & groups (`2×1`, `2×2`, `3×2`, `3×3` avatars), pin/unpin, inline rename, `ConfirmDeleteModal`.
- Unassigned Face Clustering: `GET /api/people/clusters`, `POST /api/people/clusters/dismiss` (dismissals stored in `app_settings`).
- Person Timeline: SQL-paginated (`100`/page), threshold slider, `only` (`1|true`) exclusive solo/group filter, folder match-count dropdown, Add Reference, Recompute (`POST /api/people/{id}/recompute`).

## 6. Places Map (`/places`)
- Interactive **MapLibre GL** (`maplibre-gl` `^6.21.0`, Carto Dark Matter GL style, `/maplibre-gl-worker.mjs`) loaded via `next/dynamic` (`ssr: false`).
- SSR runs `Promise.all([getLibraryStats(), getPeopleList(), getPlacesPoints()])`. Filterable by folder & person; opens bounded photo feed (`GET /api/places/photos`).

## 7. Daily Rotating Memories (`/memories`, `/memories/[id]/preview`, `/memories/[id]`)
- Thematic & anniversary stories (`GET /api/memories`) rotated daily via `memory_interactions` (`seen_date`, `saved`, `dismissed`).
- `/memories/[id]/preview` SSR runs `Promise.all([params, getLibraryStats(), getMemoriesData()])`. Frontend cache TTL is **10 min** (`600_000ms`).

## 8. Albums & Smart Rule-Based Albums (`/albums`, `/albums/[id]`)
- Manual CRUD, cover selection, ordering, ZIP export (`GET /api/albums/{id}/download`).
- Smart Albums store rules in `albums.rules_json` (`TEXT`) and preview live matches via `POST /api/albums/smart-preview`.

## 9. Collage Studio (`/collage`, `/studio`)
- Full-viewport interactive stage with slot focus/pan/zoom (`1×–3×`), rotation, brightness/contrast/saturation, drag-swap, 1–9 slot stepper, layouts (`Grid`, `Bento`, `Split`, `Editorial`, `Polaroid`, `Filmstrip`), themes, 8 social aspect ratios, `9:16` safe-zone guide, `StudioGalleryPickerModal`, and `2400px` PNG/JPEG/WebP export.

## 10. Slideshow Video Studio (`/slideshow`, `/studio`)
- Interactive filmstrip, per-slide edits, reorder by drag, framing (`cover`, `contain-blur`, `contain-dark`), Ken Burns zoom, transitions, captions, `9:16` safe-zone guide, and local `MediaRecorder` WebM/MP4 export (`720p`/`1080p`).

## 11. Duplicate & Burst Cleaner (`/culling`)
- Cross-folder SHA-256 + embedding similarity + timestamp burst grouping (`GET /api/culling/groups`, `POST /api/culling/rescan`). Modes: `all|bursts|duplicates`; auto-recommended keepers; safe Trash deletion.

## 12. Utilities & Local OCR (`/utilities`)
- Local OCR via Apple Vision (`darwin`) or RapidOCR (non-`darwin`), stored in `photo_ocr` with GIN FTS index `idx_photo_ocr_fts` (`GET /api/photos/{id}/ocr`).
- Classifies `whatsapp`, `screenshot`, `document`, and `blurry` (3×3 patch-aware Laplacian variance, default `BLUR_THRESHOLD = 75.0`). Background scan via `POST /api/utilities/scan`.

## 13. Library Insights (`/insights`)
- `GET /api/insights` powering GitHub-style shooting heatmap, time-of-day/monthly trends, exposure histograms, Internal vs External storage & folder size charts, camera/lens leaderboard, and largest photos list. URL params: `folder_id`, `year`.

## 14. Google Photos Multi-Account Sync (`/google-photos`)
- Google Photos Picker API multi-account OAuth (`photospicker.mediaitems.readonly`), `ThreadPoolExecutor(6)` parallel downloads, `<email>_synced.json` dedup, background indexing (`source="google_photos"`).
- Google Takeout `.zip`/folder importer merging `.json`/`.supplemental-metadata.json` EXIF/GPS and SHA-256 deduplicating into `YYYY/MM/`.

## 15. Photo Library & Rich Lightbox (`/library`, `PhotoLightbox.tsx`)
- Library: live folder tree preview (`preview-tree`), parallel recursive scan + SSE progress, `2048px` WebP smart previews, stale pruning, inline rename, OS-aware Reveal (`open -R` / `explorer /select`), `DeleteFolderModal`.
- Lightbox: `100%–400%` cursor zoom, 90° rotation, quality-gated bottom-right face strip (`det_score >= 0.72`, `>= 64px`, blur & pose cached), OCR drawer, EXIF/GPS, Download, Reveal, Move to Trash (`send2trash`).
