# KwikPic Features — Page-Level AI Engineering Reference

> Deterministic, page-by-page feature specification for every route in `frontend/src/app/`. Keep aligned with live code in `frontend/src/` and `backend/app/`.

---

## 1. AI Face Search (`/`)
- **UI & Files:** `src/app/(home)/page.tsx`, `src/components/FaceSearchClient.tsx`, `src/components/ReferenceUploader.tsx`, `src/components/CameraCaptureModal.tsx`, `src/components/PhotoTimelineView.tsx`, `src/components/ResultsGrid.tsx`
- **Inputs:** Drag/drop upload, browser camera (`getUserMedia` with mirror toggle & camera switch), or lightbox deep-link (`/?face_id=<id>`).
- **RAW/HEIC Handling:** `.dng` (via macOS `sips` on `darwin`) and `.heic`/`.heif` convert to JPEG via `POST /api/preview`; uploads `> 4 MB` are downscaled client-side.
- **`/?face_id=` Flow:** `ReferenceUploader` loads `/api/faces/{face_id}/crop`, stores `activeFaceId` (StrictMode-safe `loadedFaceIdRef`), and passes `face_id` to `POST /api/search` / `POST /api/people` so the backend uses the stored 512-D Postgres embedding directly.
- **Detection & Hybrid Search (`face_engine.py`, `POST /api/search`):** InsightFace `antelopev2` (`SCRFD-10GF` + `glintr100`, `CoreMLExecutionProvider` -> `CPUExecutionProvider`), `1600×1600` + `2×2` overlapping tiled detection (`15%` overlap + IoU NMS) for photos `>= 2000px`. Hybrid matching uses precomputed `person_photo_matches` for saved people (`>= 0.70`) and L2-normalized NumPy (`matrix @ q`) for unsaved faces, supporting multi-face intersection (`All Faces`).
- **Views & Params:** `Timeline` (justified edge-to-edge rows), `Masonry`, `Grid`, `Face Boxes` toggle, and `?sort=date|similarity&order=asc|desc&face_id=...`.

---

## 2. Gallery & Favorites (`/photos`, `/favorites`)
- **UI & Files:** `src/app/photos/page.tsx`, `src/app/favorites/page.tsx`, `src/components/SyncedPhotosView.tsx`, `src/components/PhotoTimelineView.tsx`, `src/components/SelectionDock.tsx`, `src/lib/photosService.ts`
- **Pagination & Filters:** SQL-paginated (`200`/page, `IntersectionObserver` infinite scroll) via `GET /api/photos` with `sort=date|size`, `order=desc|asc`, searchable **All Folders** dropdown, and `storage=internal|external` filter.
- **Local Semantic AI Search (`clip_engine.py`, `query_parser.py`, `GET /api/search/semantic`):**
  - Uses local ONNX `Xenova/clip-vit-base-patch32` embeddings (`backend/data/models/`).
  - Parses natural-language queries for known people names, date ranges/months, camera models, visual terms, and contrastive color/attribute reranking (`competing_colors_for`).
  - Precision modes: `Strict (0.25)`, `Balanced (default)`, `Broad (0.19)`.
- **Batch Dock (`SelectionDock` + `usePhotoActions`):** Multi-select or `Shift+Click` range-select to **Favorite**, **Download ZIP** (`POST /api/photos/bulk-download`), **Add to Album**, **Open in Studio** (`/studio?ids=...`), or **Delete to Trash** (`send2trash`, safely skipping offline `/Volumes/...` files).

---

## 3. Explore Scenes & Things (`/explore`, `/explore/[slug]`)
- **UI & Files:** `src/app/explore/page.tsx`, `src/app/explore/[slug]/page.tsx`, `src/components/explore/ExploreClient.tsx`, `src/components/explore/ExploreDetailClient.tsx`, `src/lib/exploreService.ts`, `backend/app/services/explore.py`
- **Behavior:** Zero-shot CLIP classification across **12 curated categories** (Weddings, Portraits, Travel, Food, Night/Celebrations, Nature, Architecture, etc.) rendered in a 4-column card grid on `/explore`.
- **Detail View (`/explore/[slug]`):** Auto-fetching infinite scroll (`IntersectionObserver`), `sort=relevance|date|size`, `order=desc|asc`, folder filter, `SelectionDock` batch actions, and `PhotoLightbox` delete sync (`invalidateExploreCache()`).
- **Backfill:** Background CLIP embedding backfill (`POST /api/clip/backfill`, `GET /api/clip/status`, `POST /api/clip/cancel`).

---

## 4. Best Shots (`/best-shots`)
- **UI & Files:** `src/app/best-shots/page.tsx`, `src/components/best-shots/BestShotsClient.tsx`, `src/lib/bestShotsService.ts`, `backend/app/services/best_shots.py`
- **Scoring:** Ranks photos using technical + aesthetic signals (Laplacian sharpness, exposure balance, colorfulness, and facial quality such as eyes open, smile/pose, framing) with optional `folder_id` filter, `score|date|size` sort, `include_utilities` toggle, and `SelectionDock` actions.

---

## 5. People, Groups & Unassigned Face Clustering (`/people`, `/people/[id]`)
- **UI & Files:** `src/app/people/(directory)/page.tsx`, `src/app/people/[id]/page.tsx`, `src/components/PeopleDirectoryClient.tsx`, `src/components/PersonTimelineClient.tsx`, `src/lib/peopleService.ts`, `backend/app/services/face_clustering.py`
- **Directory (`/people`):** Saved people & groups sorted by `is_pinned DESC, photo_count DESC`; supports **New Group** (2–9 members with `2×1`, `2×2`, `3×2`, `3×3` composite `320×320` avatars), pin/unpin, inline rename, and `ConfirmDeleteModal`.
- **Face Clustering (`GET /api/people/clusters`, `POST /api/people/clusters/dismiss`):** Clusters recurring unnamed faces so users can assign a name to create a new person or dismiss noise clusters.
- **Person Timeline (`/people/[id]`):** SQL-paginated (`100`/page + infinite scroll), `get_person_folder_counts` folder dropdown, per-person threshold slider (default `0.55`), **Add Reference** (averages embeddings), **Re-run Matching** (`POST /api/people/{id}/recompute`), `Face Boxes` toggle, and `Newest ↓ / Oldest ↑` (`?order=desc|asc` synced via `loadTimeline`).

---

## 6. Places Map (`/places`)
- **UI & Files:** `src/app/places/page.tsx`, `src/components/PlacesClient.tsx`, `src/components/PlacesMapCanvas.tsx` (loaded via `next/dynamic` `ssr: false`)
- **Behavior:** Clusters EXIF GPS-tagged photos on an interactive Leaflet/OpenStreetMap canvas (`GET /api/places/points`), filterable by **Folder** and **Person**, opening area photo feeds (`GET /api/places/photos`) with `PhotoLightbox`.

---

## 7. Daily Rotating Memories (`/memories`, `/memories/[id]/preview`, `/memories/[id]`)
- **UI & Files:** `src/app/memories/(list)/page.tsx`, `src/app/memories/[id]/preview/page.tsx`, `src/app/memories/[id]/(grid)/page.tsx`, `src/components/MemoriesClient.tsx`, `src/components/MemoryStoryModal.tsx`, `src/components/MemoryPreviewSkeleton.tsx`, `src/lib/memoriesService.ts`, `backend/app/services/memories.py`
- **Daily Rotation:** Generates thematic & anniversary stories (`GET /api/memories`). Tracks `seen_date`, `saved`, and `dismissed` in Postgres `memory_interactions` (`POST /api/memories/{id}/seen|save|dismiss`): seen memories rotate out the following day while saved memories stay accessible.
- **Navigation Flow:** Clicking a memory card opens `/memories/[id]/preview` first (using `MemoryPreviewSkeleton` during load), with **View All Photos** navigating to `/memories/[id]` and back navigation returning cleanly to `/memories`.

---

## 8. Albums & Smart Rule-Based Albums (`/albums`, `/albums/[id]`)
- **UI & Files:** `src/app/albums/(list)/page.tsx`, `src/app/albums/[id]/(detail)/page.tsx`, `src/components/AlbumsClient.tsx`, `src/components/AlbumDetailClient.tsx`, `src/components/SmartAlbumModal.tsx`, `src/components/AddToAlbumModal.tsx`, `src/lib/albumsService.ts`
- **Manual Albums:** Create/rename/delete albums, set cover photo (`PATCH /api/albums/{id}`), add/remove photos, and download album `.zip` (`GET /api/albums/{id}/download`).
- **Smart Rule-Based Albums:** Stores JSONB `rules` (`match: "all" | "any"`, `folder_ids`, `person_ids`, `camera_models`, `favorites_only`, `date_from`, `date_to`, `min_size_mb`, `min_megapixels`). Live preview via `POST /api/albums/preview-rules` before saving.

---

## 9. Collage Studio (`/collage`)
- **UI & Files:** `src/app/collage/page.tsx`, `src/components/studio/StudioClient.tsx`, `src/components/studio/InteractiveCollageStage.tsx`, `src/components/studio/collageRenderer.ts`, `src/components/studio/StudioGalleryPickerModal.tsx`, `src/lib/studioService.ts`, `src/types/studio.ts`
- **Interactive Stage:** Full-viewport fixed-height Mac workspace (`ResizeObserver` aspect-preserving stage). Click any slot to focus (dimming others) and **Edit** (in-frame pan, `1×–3×` zoom, Brightness, Contrast, Saturation), **Replace**, **Rotate** (`0°/90°/180°/270°`), or **Reset**. Drag any photo onto another slot to swap positions while keeping `slotTransforms`.
- **Layouts & Stepper:** `- N +` stepper (`1–9` slots) + wireframe strip (`Grid`, `Bento`, `Split`, `Editorial`, `Polaroid`, `Filmstrip`), **Theme** (`Midnight`, `Cream`, `Emerald`, `White`), **Spacing**, **Corner Radius**, and **Title Footer**.
- **In-Studio Gallery Picker (`StudioGalleryPickerModal`):** Scrollable **Load Album** + **Folders** sidebar, top **Saved Faces** horizontal filter row (5 visible faces + scroll arrows, seeded from `getCachedPeople()`), and infinite-scroll photo grid (`pick` & `replace` modes).
- **Social Ratios & Export:** 8 platform presets (`1:1`, `4:5`, `9:16`, `3:4`, `2:3`, `16:9`, `3:2`, `1.91:1`), preview-only `9:16` **Story / WA Safe-Zone Guide**, and `2400px` **PNG**, **JPEG**, or **WebP** export.

---

## 10. Slideshow Video Studio (`/slideshow`, `/studio`)
- **UI & Files:** `src/app/slideshow/page.tsx`, `src/app/studio/page.tsx`, `src/components/studio/InteractiveSlideshowStage.tsx`, `src/components/studio/slideshowRenderer.ts`
- **Interactive Filmstrip & Per-Slide Edits:** Click any thumbnail in the bottom filmstrip to jump & pause on that slide (`activeSlideIndex`) and pan, zoom (`1×–3×`), rotate (`0°/90°/180°/270°`), adjust Brightness/Contrast/Saturation, **Replace**, or **Reset**; drag thumbnails to reorder slides.
- **Framing & Video Export:** **Image Framing** (`cover` Fill Frame, `contain-blur` blurred photo backdrop, `contain-dark`), **Ken Burns Zoom**, **Crossfade / Cut**, captions, `9:16` Safe-Zone Guide, and local `MediaRecorder` WebM/MP4 export in **1080p Full HD** (`1080×1920` / `1920×1080`) or **720p Fast**.

---

## 11. Duplicate & Burst Cleaner (`/culling`)
- **UI & Files:** `src/app/culling/page.tsx`, `src/components/CullingClient.tsx`, `src/lib/cullingService.ts`, `backend/app/services/culling.py`
- **Behavior:** Cross-folder perceptual hash + embedding similarity + timestamp burst grouping (`GET /api/culling/groups`). Supports **Re-scan All Photos** (`POST /api/culling/rescan`), `all|bursts|duplicates` mode, `date|size` sort, similarity threshold slider (`0.86–0.98`), auto-recommended keepers, and Trash deletion. Cached 1 hour in `cullingService.ts`.

---

## 12. Utilities & Local OCR (`/utilities`)
- **UI & Files:** `src/app/utilities/page.tsx`, `src/components/UtilitiesClient.tsx`, `src/lib/utilitiesService.ts`, `backend/app/services/utilities.py`, `backend/app/services/utilities_backfill.py`
- **Local OCR:** Uses **Apple Vision** (`VNRecognizeTextRequest`) on macOS and **RapidOCR** (`rapidocr-onnxruntime`) on Windows/Linux (`GET /api/photos/{id}/ocr`).
- **Clutter Categories:** Classifies **WhatsApp Images**, **Screenshots**, **Documents**, and **Blurry Photos** (patch-aware Laplacian variance) with background scan (`POST /api/utilities/scan`) and bulk cleanup.

---

## 13. Library Insights (`/insights`)
- **UI & Files:** `src/app/insights/page.tsx`, `src/components/insights/InsightsClient.tsx`, `src/components/insights/ShootingHeatmapCard.tsx`, `src/components/insights/ExposureHistogramsCard.tsx`, `src/components/insights/StorageChartsCard.tsx`, `src/components/insights/GearLeaderboardCard.tsx`, `src/components/insights/LargestPhotosCard.tsx`, `src/lib/insightsService.ts`
- **Analytics (`GET /api/insights`):** GitHub-style shooting activity heatmap (year selector + day hover tooltip), time-of-day & monthly capture trends, ISO/aperture/shutter/focal-length histograms, Internal vs. External storage & Top Folders by Size (linking to `/photos?folder=<id>`), and Camera & Lens leaderboard.

---

## 14. Google Photos Multi-Account Sync (`/google-photos`)
- **UI & Files:** `src/app/google-photos/page.tsx`, `src/components/GooglePhotosSyncCard.tsx`, `src/lib/googlePhotosService.ts`, `backend/app/services/google_picker.py`, `backend/app/services/takeout_importer.py`
- **Google Picker API:** Multi-account OAuth (`photospicker.mediaitems.readonly`), parallel original downloads (`ThreadPoolExecutor(6)`), `mediaItem.id` deduplication, background face indexing (`source="google_photos"`).
- **Google Takeout:** Accepts `.zip` or extracted folders, merges `.json` / `.supplemental-metadata.json` timestamps & GPS into EXIF, deduplicates via SHA-256, organizes into `YYYY/MM`, and indexes.

---

## 15. Photo Library & Rich Lightbox (`/library`, `PhotoLightbox.tsx`)
- **Library (`/library`):** `FolderScanner.tsx`, live folder tree preview (`GET /api/folders/preview-tree`), parallel recursive scan + SSE progress (`/api/index/events`), `2048px` WebP smart previews, stale-photo pruning, inline rename, OS-aware Reveal (`open -R` on macOS, `explorer /select` on Windows), and `DeleteFolderModal`.
- **Lightbox (`PhotoLightbox.tsx`):** Cursor-centered zoom (`100%–400%`), clockwise **90° view rotation**, bottom-right quality-gated face strip (`det_score >= 0.72`, `>= 64px`, blur & pose checks cached in `faces`, `320×320` crop cache), OCR text drawer, EXIF/GPS details, Download, Reveal, and **Move to Trash** (`ConfirmDeleteModal`).
