# Frontend Domain (`frontend/`)

## Pages & Layout
- `src/app/`: App Router pages (`/`, `/photos`, `/favorites`, `/google-photos`, `/library`, `/people`, `/people/[id]` + `loading.tsx`), plus `/api/cache/invalidate`.
- Every SSR `page.tsx` runs `Promise.all([...])` with 1-hour global caches (`statsService.ts`, `photosService.ts`, `peopleService.ts`, `googlePhotosService.ts`).

## Key Components (`src/components/`)
- **Face Search (`/`)**: `FaceSearchClient.tsx`, `ReferenceUploader.tsx` (handles `/?face_id=...` auto-search & save via `activeFaceId` without re-detecting tight crops, HEIC/DNG preview conversion, threshold slider `0.20–0.80`), `CameraCaptureModal.tsx`, `ResultsGrid.tsx`.
- **Gallery & Favorites (`/photos`, `/favorites`)**: `SyncedPhotosView.tsx` (200/page infinite scroll, Internal/External storage filter, searchable `All Folders` dropdown, full-height empty state).
- **Timeline & Lightbox**:
  - `PhotoTimelineView.tsx`: Date-grouped justified rows (`useMemo` `laidOutMonths`, `decoding="async"`, `[content-visibility:auto]`, hover face boxes, favorite star, selection).
  - `PhotoLightbox.tsx`: Cursor zoom (`100%–400%`) & pan, EXIF/GPS Maps link, Open in Finder, Copy Path, Download, and **Apple-style bottom-right face strip** (10 fixed-width `w-11` faces + `snap-x` scroll, `ring-1` border, saved people sorted first → `/people/{id}`, unregistered faces → `/?face_id={id}`).
- **People (`/people`, `/people/[id]`)**: `PeopleDirectoryClient.tsx` (`?v=updated_at` avatar cache-busting, pin, group creation, rename, delete modal), `PersonTimelineClient.tsx` (2-row header card, Threshold left, `All Folders` match-count dropdown + `Face Boxes` + `Newest ↓` right, `PAGE_SIZE=100` infinite scroll, `window.history.replaceState` URL sync).
- **Google Photos (`/google-photos`)**: `GooglePhotosPageClient.tsx`, `GooglePhotosSyncCard.tsx` (Google Picker default tab + Takeout Import, StrictMode `handledOAuthRef` guard, live SSE `/api/index/events` + polling progress bar isolated from `FolderScanner`, `ConfirmDeleteModal` on disconnect).
- **Photo Library (`/library`)**: `LibraryClient.tsx`, `FolderScanner.tsx` (folder tree preview, `min-w-0 break-all` card names, `Sync Local Folder` ignores `source === "google_photos"`, `DeleteFolderModal`).
- **Shared**: `Sidebar.tsx`, `SelectionDock.tsx` + `hooks/usePhotoActions.ts` (bulk favorite, ZIP download, bulk delete skipping offline files), `ConfirmDeleteModal.tsx`, `PageTransition.tsx`.

## Types & Utils
- `src/types/`: `components.ts`, `face-search.ts`, `cache.ts` (all component prop interfaces centralized here).
- `src/lib/`: `api.ts`, `cacheRegistry.ts`, `statsService.ts`, `photosService.ts`, `peopleService.ts`, `googlePhotosService.ts`, `face-colors.ts`.
