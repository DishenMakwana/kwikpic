# Architecture

## Monorepo Layout
- `backend/`: Python `>=3.12,<3.13` + FastAPI + InsightFace (`antelopev2`) + CLIP (`Xenova/clip-vit-base-patch32`) + OpenCV/OCR + PostgreSQL 14+ (`psycopg_pool`).
- `frontend/`: Next.js `16.5.0` App Router + React `19` + TypeScript `5.7` + Tailwind CSS `4` + MapLibre GL `^6.21.0` + Framer Motion `^14.14.0`.
- `dev.sh` / `dev.ps1`: Unified macOS/Linux and Windows dev launchers.
- `project-brain/`: Structured engineering knowledge base (`features/`, `pages/`, `memory/`, `standards/`, `tasks/`, `templates/`, `cache/`).

## Request & Data Flow
1. Browser requests Next.js SSR pages (`frontend/src/app/**/page.tsx`, `force-dynamic`) or client `/api/*` endpoints.
2. `next.config.ts` rewrites `/api/*` to `http://127.0.0.1:8000/api/*`.
3. SSR pages run parallel `Promise.all([...])` calls into `frontend/src/lib/*Service.ts`, backed by `React.cache(...)` + `BoundedMap` global caches (`cacheRegistry.ts`).
4. FastAPI (`backend/app/main.py`) executes SQL queries via `Database` (`psycopg_pool`), NumPy matrix similarity search (`load_all_face_records`, `load_all_photo_embeddings`), and background worker services (`indexer`, `clip_backfill`, `utilities_backfill`, `google_picker`, `takeout_importer`).
5. Generated media and local state live under `backend/data/`:
   - `thumbs/{photo_id}.jpg` (`480px` JPEG)
   - `previews/{photo_id}.webp` (`2048px` WebP, quality `85`)
   - `face_crops/{face_id}.jpg` (`320×320` JPEG)
   - `people/{person_id}.jpg` (single or `2×1`/`2×2`/`3×2`/`3×3` group grid avatar)
   - `models/` (local InsightFace + ONNX CLIP models)
   - `google_accounts/` (OAuth tokens & `<email>_synced.json`)

## Caching Layers (No PostgreSQL Materialized Views)
KwikPic uses **zero** PostgreSQL Materialized Views (`mvs: []`). Performance relies on:
- **Frontend Global Registry (`cacheRegistry.ts`, `data/cache.ts`):**
  - `CACHE_TTLS.statsActiveMs = 3_000` (3s while scanning)
  - `CACHE_TTLS.memoriesMs = 600_000` (10 min)
  - `statsIdleMs`, `photosMs`, `peopleMs`, `personTimelineMs`, `folderTreeMs`, `albumsMs` = `3_600_000` (1 hour)
  - `staleGraceMs = 7_200_000` (2 hours)
  - `CACHE_LIMITS`: `defaultMaxSize = 200`, `photosMaxSize = 300`, `timelinesMaxSize = 200`, `treePreviewMaxSize = 100`
  - Scoped invalidation via `invalidateCache(prefix, scope)` and `POST /api/cache/invalidate` (`"all" | "stats" | "photos" | "people" | "albums" | "memories"`).
- **Backend In-Memory Caches:**
  - Stats TTL cache (`3s` when idle; bypassed on `fresh=True` or active scan)
  - RAM L2-normalized face embedding matrix + precomputed `person_photo_matches`
  - RAM CLIP photo embedding matrix + cached library mean vector (hubness centering)
  - Bounded LRU (`128`) CLIP prompt ensemble cache (`semantic_ranker.py`)
  - Category prompt matrix cache (`explore.py`), aesthetic vectors cache (`best_shots.py`)
  - Best Shots cache (`300s` TTL), Utilities summary cache (`60s` TTL), Memories daily cache (cleared on interaction mutations)
  - Precomputed relational table `person_photo_matches` and GIN FTS index `idx_photo_ocr_fts`.

## Cross-Platform Strategy
- **macOS (`darwin`):** `CoreMLExecutionProvider` (fallback `CPUExecutionProvider`), Apple Vision OCR (`pyobjc-framework-vision` + `pyobjc-framework-quartz`), `sips` for `.dng` decoding, `open -R` for Finder reveal.
- **Windows (`win32`) / Linux:** ONNX CPU runtime, `rapidocr-onnxruntime` OCR, `explorer /select,<path>` for Explorer reveal.
- **Path Display:** Frontend helpers split paths with `/[/\\]/` rather than assuming `/`.
