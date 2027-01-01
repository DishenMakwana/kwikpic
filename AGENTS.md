# AGENTS.md — KwikPic Repository Guide for AI Coding Agents

> KwikPic is a privacy-first, local AI photo & face search studio built for **macOS** (Apple Silicon CoreML + Vision OCR) and **Windows 10/11** (CPU/ONNX + RapidOCR) using **Next.js 16.5.0**, **FastAPI**, **InsightFace (`antelopev2`)**, **CLIP (`Xenova/clip-vit-base-patch32`)**, and **PostgreSQL 14+**.

---

## 1. Essential Commands

### Launchers
- **macOS / Linux:** `./dev.sh` (Backend `http://127.0.0.1:8000` + Frontend `http://localhost:3002`)
- **Windows PowerShell:** `.\dev.ps1`
- **Manual:**
  - Backend: `cd backend && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload`
  - Frontend: `cd frontend && npm run dev -- --port 3002`

### Verification (Run Before Finishing Any Edit)
```bash
# Frontend static checks (must all report 0 errors/issues)
cd frontend
npx tsc --noEmit
npm run lint
bun x knip
npm run build

# Backend tests (requires local PostgreSQL; creates/drops temp kwikpic_test_* schemas)
cd ../backend
uv run pytest -v
```

---

## 2. Hard Architectural & Code Rules

1. **TypeScript & Types Placement:**
   - Strict mode enabled (`npx tsc --noEmit` = 0 errors).
   - **Never** define `interface` or `type` inside `frontend/src/components/**`. All component props, data models, and shared types belong in `frontend/src/types/` (`best-shots.ts`, `cache.ts`, `components.ts`, `explore.ts`, `face-search.ts`, `insights.ts`, `studio.ts`).
2. **Top-Level Imports Only:**
   - All `import` statements must be at the top of the file (only exceptions: `next/dynamic(() => import(...))` in `PlacesClient.tsx` for MapLibre GL SSR avoidance, and OS-guarded `try/except` in `backend/app/services/utilities.py`).
3. **Zero Dead Code:**
   - Run `bun x knip` after changes; remove any unused exports, files, or dependencies.
4. **SSR & Local Caching (`project-brain/standards/performance.md`):**
   - `app/**/page.tsx` must fetch initial data in parallel via `Promise.all([...])` and wrap client views in `<Suspense fallback={<PageSkeleton />}>` paired with `loading.tsx`.
   - Client/SSR service caches live in `frontend/src/lib/*Service.ts` using `React.cache(...)` + `getGlobalCache(...)` (`CACHE_TTLS`: `statsActiveMs = 3_000`, `memoriesMs = 600_000`, other idle caches `= 3_600_000` via `cacheRegistry.ts`). Always clear relevant caches in `invalidateCache(...)` in `frontend/src/lib/api.ts`.
5. **Cross-Platform (macOS + Windows) Rules:**
   - Never assume `/` path separators in frontend display helpers — always split with `/[/\\]/`.
   - Gate macOS-only Python packages (`pyobjc-framework-vision`, `pyobjc-framework-quartz`) with `; sys_platform == 'darwin'` and Windows/Linux OCR (`rapidocr-onnxruntime`) with `; sys_platform != 'darwin'` in `backend/pyproject.toml`.
   - Gate `sips` (`.dng` decode) and `open -R` behind `sys.platform == "darwin"`; use `explorer /select,<path>` on `win32`.

---

## 3. Knowledge Base Index (`project-brain/`)

- [features/index.md](project-brain/features/index.md) — Master catalog of all 15 feature specs (`project-brain/features/[slug]/README.md`)
- [pages/](project-brain/pages/) — Deep route-by-route calculation, state & UI lineage docs
- [features.md](project-brain/memory/features.md) — Page-by-page feature specs, endpoints, algorithms & constraints
- [routing.md](project-brain/memory/routing.md) — Complete 22-route matrix, `loading.tsx` skeletons, SSR calls & URL params
- [api.md](project-brain/memory/api.md) — FastAPI endpoint contracts (75 endpoints)
- [database.md](project-brain/memory/database.md) — PostgreSQL schema (13 tables, no Materialized Views) & indexes
- [architecture.md](project-brain/memory/architecture.md) — System architecture & caching layers
- [standards/](project-brain/standards/) — TypeScript, React, Next.js, Performance, Security & Naming rules
