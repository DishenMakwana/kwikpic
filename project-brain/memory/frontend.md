# Frontend Domain (`frontend/`)

## Structure
- `src/app/`: **22** App Router pages (`export const dynamic = "force-dynamic"`), paired `loading.tsx` skeletons, plus `src/app/api/cache/invalidate/route.ts`.
- `src/data/cache.ts`: `CACHE_LIMITS`, `CACHE_TTLS` (`statsActiveMs = 3_000`, `memoriesMs = 600_000`, idle caches `= 3_600_000`, `staleGraceMs = 7_200_000`), `getDynamicStatsTtlMs`, `getApiBaseUrl`.
- `src/types/`: Centralized TypeScript types (`best-shots.ts`, `cache.ts`, `components.ts`, `explore.ts`, `face-search.ts`, `insights.ts`, `photo-export.ts`, `studio.ts`). Never define `interface` or `type` inside `src/components/**`.
- `src/hooks/`: `usePhotoActions.ts` (bulk favorite, ZIP download via `POST /api/photos/download-zip`, bulk trash delete).

## Service Layer (`src/lib/`, 19 modules)
- **13 Cached SSR/Client Services** (`React.cache` + `getGlobalCache` from `cacheRegistry.ts`):
  - `albumsService.ts`, `bestShotsService.ts`, `cullingService.ts`, `exploreService.ts`, `googlePhotosService.ts`, `insightsService.ts`, `memoriesService.ts`, `peopleService.ts`, `photosService.ts`, `placesService.ts`, `statsService.ts`, `studioService.ts`, `utilitiesService.ts`.
- **API & Utilities:**
  - `api.ts` — typed HTTP client, `invalidateCache(prefix, scope)`, `thumbnailUrl`, `fullImageUrl`, `convertToBrowserImage`, `searchByFace`, `previewPhotosExport`, `exportPhotosCopies`, scan/album/memory/people/places/utilities helpers.
  - `cacheRegistry.ts` — `BoundedMap`, `getGlobalCache`, `clearAllGlobalCaches` on `globalThis.__appCacheRegistry`.
  - `lightboxUrl.ts` — `getPhotoIdFromUrl` / `setPhotoIdInUrl`.
  - `face-colors.ts`, `toast.ts`, `whatsapp.ts`.

## Key Components (`src/components/`)
- **Navigation & Shared:** `Sidebar.tsx` (collapsible 4-group nav: Browse & Search, Curated & Collections, Create, Cleanup & Sources), `PageTransition.tsx`, `PageSkeletons.tsx`, `SelectionDock.tsx` (with optional `onOpenExportCopies`), `ExportCopiesModal.tsx` (batch/single copy export with presets, custom format/quality/size, metadata policy defaulting to `preserve`, naming/collision options, and live dry-run preview), `ConfirmDeleteModal.tsx`, `DeleteFolderModal.tsx`.
- **Timeline & Lightbox:** `PhotoTimelineView.tsx` (justified date-grouped rows, hover face boxes, favorite star, range select), `PhotoLightbox.tsx` (100%–400% cursor zoom, 90° rotation, bottom-right quality-gated face strip, OCR drawer, EXIF/GPS, Reveal, Download, Move to Trash).
- **Face Search (`/`):** `FaceSearchClient.tsx`, `ReferenceUploader.tsx` (`/?face_id=` direct DB embedding), `CameraCaptureModal.tsx`, `ResultsGrid.tsx`.
- **Gallery & Favorites (`/photos`, `/favorites`):** `SyncedPhotosView.tsx` (200/page infinite scroll, folder & storage filters, hybrid semantic/OCR search bar with precision presets).
- **Explore (`/explore`, `/explore/[slug]`):** `explore/ExploreClient.tsx`, `explore/ExploreDetailClient.tsx`.
- **Best Shots (`/best-shots`):** `best-shots/BestShotsClient.tsx` (`folder`, `tier`, `focus`, `sort`, `order`).
- **People (`/people`, `/people/[id]`):** `PeopleDirectoryClient.tsx` (groups, pins, Suggested People clusters), `PersonTimelineClient.tsx` (100/page, threshold slider, `only` exclusive solo/group filter, folder match dropdown, add reference, recompute).
- **Places (`/places`):** `PlacesClient.tsx` (dynamically imports `PlacesMapCanvas` with `ssr: false`), `PlacesMapCanvas.tsx` (`maplibre-gl` `^6.21.0`, Carto Dark Matter GL style, `/maplibre-gl-worker.mjs`).
- **Memories (`/memories`, `/memories/[id]/preview`, `/memories/[id]`):** `MemoriesClient.tsx`, `MemoryStoryModal.tsx`, `MemoryPreviewSkeleton.tsx`.
- **Albums (`/albums`, `/albums/[id]`):** `AlbumsClient.tsx`, `AlbumDetailClient.tsx`, `SmartAlbumModal.tsx`, `AddToAlbumModal.tsx`.
- **Creative Studios (`/collage`, `/slideshow`, `/studio`):** `studio/StudioClient.tsx`, `studio/InteractiveCollageStage.tsx`, `studio/collageRenderer.ts`, `studio/InteractiveSlideshowStage.tsx`, `studio/slideshowRenderer.ts`, `studio/StudioGalleryPickerModal.tsx`.
- **Cleanup & Insights (`/culling`, `/utilities`, `/insights`):** `CullingClient.tsx`, `UtilitiesClient.tsx`, `insights/InsightsClient.tsx` (+ Heatmap, Exposure Histograms, Storage Charts, Gear Leaderboard, Largest Photos cards).
- **Sources (`/google-photos`, `/library`):** `GooglePhotosPageClient.tsx`, `GooglePhotosSyncCard.tsx`, `LibraryClient.tsx`, `FolderScanner.tsx`.
