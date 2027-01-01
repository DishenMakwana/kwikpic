# Completed Tasks

## TASK-20261230-01 — Batch Photo Export, Compression & Metadata Controls
- **Date:** `2026-12-30`
- **Classification:** `feature`
- **Complexity:** `M`
- **Status:** `Completed`
- **Commit(s):** `working-tree`
- **Goal:** Add a new Export Copies workflow alongside existing Download ZIP / Download actions so users can export resized, compressed, uniquely named, and metadata-controlled copies without modifying originals.
- **Files Changed:** `backend/app/services/photo_export.py` (new), `backend/app/db.py` (`get_photos_for_export`), `backend/app/main.py` (`POST /api/photos/export/preview`, `POST /api/photos/export`, CORS `expose_headers`), `backend/tests/test_photo_export.py` (new, 9 tests), `frontend/src/types/photo-export.ts` (new), `frontend/src/types/components.ts` (`onOpenExportCopies`), `frontend/src/lib/api.ts` (`previewPhotosExport`, `exportPhotosCopies`), `frontend/src/components/ExportCopiesModal.tsx` (new), `frontend/src/components/SelectionDock.tsx`, `frontend/src/components/SyncedPhotosView.tsx`, `frontend/src/components/AlbumDetailClient.tsx`, `frontend/src/components/PhotoLightbox.tsx`.
- **Key Decisions & Behavior:** Preserves existing `POST /api/photos/download-zip` and `GET /api/albums/{album_id}/download` unchanged. Presets: `original`, `high` (JPEG 92, full res), `balanced` (JPEG 82, 2048px), `small` (WebP 75, 1280px), `custom` (JPEG/WebP/PNG, quality 1–100, optional max long edge 64–16384px). Default `metadata_mode` is `"preserve"` (keeps EXIF/ICC/GPS; always transposes upright, normalizes Orientation to `1`, strips stale MakerNotes/thumbnails); supports `"strip_location"` and `"strip_all"`. Case-insensitive `FilenameAllocator` handles `rename` (`_2`, `_3` including pre-suffixed names) and `skip`. Offline 2048px preview fallback is opt-in (`allow_offline_preview=False`). Bounded at 500 photos / 2 GiB. Single-file response supported for Lightbox.
- **Validation:** `uv run pytest tests/test_photo_export.py -v` (9 passed); `npm run lint` (0 errors); `npx knip` (0 issues after unexporting `PhotoExportPreviewItem`); `npx tsc --noEmit` (0 errors in new/edited files; 2 pre-existing unused-import errors in `FolderScanner.tsx` and `usePhotoActions.ts`).
- **Roadmap Note:** `TASK-20261230-02` through `TASK-20261230-09` in `advanced-feature-roadmap-2026-12-30.md` were marked `Won't implement` (user-declined on 2026-12-30).
- **Knowledge Sync:** Updated `features/{gallery-and-semantic-search,photo-library-and-lightbox,albums-and-smart-albums}/README.md`, `pages/{photos-gallery,album-detail}.md`, and `memory/{api,backend,frontend}.md`.

## TASK-20261229-01 — Hybrid Semantic + OCR/FTS Search Relevance Engine
- **Date:** `2026-12-29`
- **Classification:** `feature`
- **Complexity:** `L`
- **Status:** `Completed`
- **Commit(s):** `ca37aa6` (+ staged `query_parser.py`, `clip_engine.py`, `db.py`, `main.py` updates)
- **Goal:** Upgrade `/api/search/semantic` precision & recall without changing `Xenova/clip-vit-base-patch32` or re-indexing photos.
- **Changes:** Added `backend/app/services/semantic_ranker.py` (2-template prompt ensemble `0.45`/`0.55` with LRU 128, mean-centering `alpha=0.25`, adaptive cutoff `z=2.2` + gap `0.045`, RRF `k=60` fusing semantic + `photo_ocr` FTS/filename/folder, clutter `-0.0045`, blur `-0.0030` `<50.0`, favorite `+0.0018`) and `backend/tests/test_semantic_relevance.py` (7 tests).
- **Validation:** 70 pytest tests across backend suite; `memory/semantic-search-relevance-plan.md` updated with final shipped parameters.

## TASK-20261228-01 — AGENTS.md Guide, Albums/Memories Caching & Scoped Invalidation
- **Date:** `2026-12-28`
- **Classification:** `performance`
- **Complexity:** `M`
- **Status:** `Completed`
- **Commit(s):** `4dfa20d`, `700afb5`
- **Goal:** Add caching for `/albums` and `/memories` (`CACHE_TTLS.memoriesMs = 10 min`, `albumsMs = 1h`), expand `/api/cache/invalidate` scopes, and establish `AGENTS.md`.
- **Changes:** `frontend/src/lib/albumsService.ts`, `memoriesService.ts`, `frontend/src/app/api/cache/invalidate/route.ts`, `frontend/src/data/cache.ts`, `AGENTS.md`.

## TASK-20261227-01 — Places SSR Caching & Lightbox URL Photo Sync
- **Date:** `2026-12-27`
- **Classification:** `performance`
- **Complexity:** `S`
- **Status:** `Completed`
- **Commit(s):** `f97cf85`, `fd9e28e`
- **Goal:** Add `placesService.ts` SSR caching for `/places` (`Promise.all([getLibraryStats(), getPeopleList(), getPlacesPoints()])`) and `?photo=` URL sync helper (`lightboxUrl.ts`).
- **Changes:** `frontend/src/lib/placesService.ts`, `frontend/src/app/places/page.tsx`, `frontend/src/lib/lightboxUrl.ts`.

## TASK-20261226-01 — Person Timeline Exclusive Solo/Group Filter Tests
- **Date:** `2026-12-26`
- **Classification:** `feature`
- **Complexity:** `S`
- **Status:** `Completed`
- **Commit(s):** `ff22dab`
- **Goal:** Support and test `only=1|true` exclusive solo/group filtering on `/people/[id]` and `GET /api/people/{person_id}`.
- **Changes:** `backend/tests/test_person_exclusive.py`, `frontend/src/app/people/[id]/page.tsx`, `frontend/src/components/PersonTimelineClient.tsx`.

## TASK-20261225-01 — Culling Service Caching & Fetch Improvements
- **Date:** `2026-12-25`
- **Classification:** `performance`
- **Complexity:** `S`
- **Status:** `Completed`
- **Commit(s):** `9020680`
- **Goal:** Add `cullingService.ts` caching and refine duplicate/burst fetching on `/culling`.

## TASK-20261224-01 — Cross-Platform macOS + Windows Compatibility
- **Date:** `2026-12-24`
- **Classification:** `feature`
- **Complexity:** `M`
- **Status:** `Completed`
- **Commit(s):** `c7cd079`
- **Goal:** Add Windows 10/11 support (`dev.ps1`, platform-gated `rapidocr-onnxruntime` vs `pyobjc-framework-vision`, `explorer /select`, `/[/\\]/` path splitting).

## TASK-20261223-01 — App Router Loading Skeletons Rollout
- **Date:** `2026-12-23`
- **Classification:** `refactor`
- **Complexity:** `S`
- **Status:** `Completed`
- **Commit(s):** `ba8bf91`
- **Goal:** Ensure paired `loading.tsx` skeletons across routes including Google Photos, Library, and Photos pages.

## TASK-20261222-01 — Collage & Slideshow Video Studios
- **Date:** `2026-12-22`
- **Classification:** `feature`
- **Complexity:** `L`
- **Status:** `Completed`
- **Commit(s):** `e6c5107`
- **Goal:** Ship interactive `/collage`, `/slideshow`, and `/studio` workspaces with `collageRenderer.ts`, `slideshowRenderer.ts`, `StudioGalleryPickerModal.tsx`, `2400px` image export, and local `MediaRecorder` video export.

## TASK-20261221-01 — Best Shots Scoring & Filtering Service
- **Date:** `2026-12-21`
- **Classification:** `feature`
- **Complexity:** `M`
- **Status:** `Completed`
- **Commit(s):** `280df55`
- **Goal:** Ship `best_shots.py` and `/best-shots` with `folder`, `tier` (`top10|top25|score75|all`), `focus` (`all|people|scenic`), `sort`, and `order` parameters.

## TASK-20261220-01 — AI Things & Scenes Explorer (`/explore`)
- **Date:** `2026-12-20`
- **Classification:** `feature`
- **Complexity:** `M`
- **Status:** `Completed`
- **Commit(s):** `0c9668b`
- **Goal:** Ship zero-shot CLIP Explore across 12 curated slugs with `/explore/[slug]` detail view and infinite scroll.

## TASK-20261219-01 — Library Insights Analytics (`/insights`)
- **Date:** `2026-12-19`
- **Classification:** `feature`
- **Complexity:** `M`
- **Status:** `Completed`
- **Commit(s):** `355fb62`
- **Goal:** Ship shooting heatmap, exposure histograms, storage/folder charts, camera/lens leaderboard, and largest photos cards.

## TASK-20261218-01 — Utilities Clutter Classification & Local OCR (`/utilities`)
- **Date:** `2026-12-18`
- **Classification:** `feature`
- **Complexity:** `L`
- **Status:** `Completed`
- **Commit(s):** `0dfa326`
- **Goal:** Ship `UtilitiesBackfillService`, `photo_ocr` table with GIN `idx_photo_ocr_fts`, Apple Vision / RapidOCR, and clutter categories (`whatsapp`, `screenshot`, `document`, `blurry`).

## TASK-20261217-01 — Manual & Smart Rule-Based Albums + Locked Photo Guard
- **Date:** `2026-12-17`
- **Classification:** `feature`
- **Complexity:** `L`
- **Status:** `Completed`
- **Commit(s):** `b3b7826`
- **Goal:** Ship `albums`/`album_photos` (`rules_json TEXT`), `POST /api/albums/smart-preview`, ZIP export, and `is_locked = FALSE` DB filtering.

## TASK-20261216-01 — Daily Rotating Memories & Story Modal (`/memories`)
- **Date:** `2026-12-16`
- **Classification:** `feature`
- **Complexity:** `M`
- **Status:** `Completed`
- **Commit(s):** `0bfd70f`
- **Goal:** Ship `memories.py`, `memory_interactions` table, `/memories/[id]/preview`, `/memories/[id]`, and daily rotation tests.

## TASK-20261215-01 — Interactive Places GPS Map (`/places`)
- **Date:** `2026-12-15`
- **Classification:** `feature`
- **Complexity:** `M`
- **Status:** `Completed`
- **Commit(s):** `7bac74c`
- **Goal:** Ship `PlacesClient`, `PlacesMapCanvas` (`maplibre-gl` `^6.21.0` + Carto Dark Matter GL), and `/api/places/*` endpoints.

## TASK-20261214-01 — Unknown Face Auto-Clustering (`Suggested People`)
- **Date:** `2026-12-14`
- **Classification:** `feature`
- **Complexity:** `M`
- **Status:** `Completed`
- **Commit(s):** `427488d`
- **Goal:** Ship `face_clustering.py`, `GET /api/people/clusters`, and `POST /api/people/clusters/dismiss` persisted in `app_settings`.

## TASK-20261213-01 — Smart Duplicate & Burst Shot Culling (`/culling`)
- **Date:** `2026-12-13`
- **Classification:** `feature`
- **Complexity:** `M`
- **Status:** `Completed`
- **Commit(s):** `8d703b7`
- **Goal:** Ship `culling.py` (SHA-256 + cosine similarity + timestamp bursts + `_UnionFind`), `/culling` UI, and `send2trash` safe cleanup.

## TASK-20261212-01 — Local CLIP Semantic Search & Backfill
- **Date:** `2026-12-12`
- **Classification:** `feature`
- **Complexity:** `L`
- **Status:** `Completed`
- **Commit(s):** `4b2e19f`
- **Goal:** Ship `clip_engine.py`, `clip_backfill.py`, `query_parser.py`, `photo_embeddings`, and `/api/search/semantic*`.

## TASK-20261211-01 — Initial Multi-Feature Platform Rollup
- **Date:** `2026-12-11`
- **Classification:** `feature`
- **Complexity:** `L`
- **Status:** `Completed`
- **Commit(s):** `fd56828`
- **Goal:** Baseline multi-feature release preparing KwikPic's expanded AI, studio, and collection architecture.

## TASK-20261209-01 — Parallel SSR Caching, Component Types, Knip Cleanup & Project Brain v2
- **Date:** `2026-12-09`
- **Classification:** `refactor`
- **Complexity:** `M`
- **Status:** `Completed`
- **Goal:** Parallelize `/google-photos` SSR + 1h cache, centralize component types, pass `knip` cleanly, update `README.md`, and initialize `project-brain/`.
- **Validation:** `tsc --noEmit` (0), `eslint` (0), `bun x knip` (0 issues).

## TASK-20261208-01 — Google Photos Multi-Account Sync, People Details Pagination & 6-Member Group Avatars
- **Date:** `2026-12-08`
- **Classification:** `feature`
- **Complexity:** `L`
- **Status:** `Completed`
- **Goal:** Add Google Photos Picker API + Takeout importer, isolated SSE progress UI, `ConfirmDeleteModal`, SQL pagination (`100`/page) + folder filter on `/people/[id]`, and `3×2`/`3×3` group avatars.
- **Validation:** `pytest` (25 passed), `tsc --noEmit` (0), `eslint` (0).

## TASK-20261207-01 — Lightbox Apple-Style Face Strip & Quality Filtering
- **Date:** `2026-12-07`
- **Classification:** `feature`
- **Complexity:** `M`
- **Status:** `Completed`
- **Goal:** Compact bottom-right face strip (10 visible + scroll), saved people first, `/people/{id}` & `/?face_id=` navigation, `1h` crop caching, and `det_score`/size/blur/pose filtering.
- **Validation:** `pytest` (22 passed), `tsc --noEmit` (0), `eslint` (0).
