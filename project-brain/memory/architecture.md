# Architecture

## Monorepo Layout
- `backend/`: Python `3.12` + FastAPI + InsightFace (`antelopev2`) + PostgreSQL (`psycopg_pool`).
- `frontend/`: Next.js `16.5.0` App Router + React `19` + TypeScript `5` + Tailwind CSS `4`.
- `dev.sh`: Unified dev launcher.

## Request & Data Flow
1. Browser calls Next.js SSR pages (`app/*/page.tsx`) or client `/api/*` routes.
2. `next.config.ts` rewrites `/api/*` to `http://127.0.0.1:8000/api/*` (100 MB body limit).
3. SSR services (`statsService.ts`, `photosService.ts`, `peopleService.ts`, `googlePhotosService.ts`) run parallel `Promise.all` fetches with 1-hour global caches (`cacheRegistry.ts`).
4. Face matching uses an in-memory L2-normalized NumPy matrix (`db.load_all_face_records()`) plus precomputed `person_photo_matches` in Postgres.
5. Thumbnails (`480px` JPEG), smart previews (`2048px` WebP), face crops (`320px` JPEG), people avatars, and Google account tokens live under `backend/data/`.
