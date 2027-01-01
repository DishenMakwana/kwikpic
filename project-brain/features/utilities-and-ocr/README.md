---
name: utilities-and-ocr
description: Smart clutter classification (WhatsApp, Screenshot, Document, Blurry) with patch-aware Laplacian blur detection and cross-platform local OCR (macOS Apple Vision / Windows-Linux RapidOCR) indexed in PostgreSQL GIN FTS. Use when working on /utilities, /api/utilities/*, GET /api/photos/{id}/ocr, utilities.py, or utilities_backfill.py.
status: Verified
routes: ["/utilities"]
apis: ["GET /api/utilities/summary", "GET /api/utilities/photos", "POST /api/utilities/scan", "GET /api/utilities/status", "POST /api/utilities/cancel", "GET /api/photos/{photo_id}/ocr"]
tables: ["photos", "photo_ocr"]
mvs: []
last_verified: "2026-12-29"
---

# Feature: Smart Utilities & Local OCR (`utilities-and-ocr`)

## Scope & Boundaries

- **Use when** modifying clutter classification (`whatsapp`, `screenshot`, `document`, `blurry`), Laplacian blur scoring, local OCR extraction (Apple Vision on macOS, RapidOCR ONNX on Windows/Linux), background utilities backfill, `/utilities`, `/api/utilities/*`, or `GET /api/photos/{photo_id}/ocr`.
- **Do NOT use when** modifying hybrid CLIP+OCR ranking on `/photos` (see `gallery-and-semantic-search`) or burst/duplicate grouping (see `duplicate-culling`).

## A. Feature Overview & Page Docs

Smart Utilities isolates low-value clutter (WhatsApp forwards, screenshots, text documents/receipts, and blurry shots) from the rest of the library while simultaneously extracting searchable on-image text locally into `photo_ocr` (GIN full-text index `idx_photo_ocr_fts`). That OCR corpus powers both the `/utilities` search bar and hybrid natural-language search on `/photos`.

- Page Doc: [utilities.md](../../pages/utilities.md) — Route `/utilities` (`frontend/src/app/utilities/page.tsx`)

## B. Complete Functionality

- **Summary Dashboard (`GET /api/utilities/summary`):** Reports count and byte totals for `whatsapp`, `screenshot`, `document`, `blurry`, plus `scanned_count` and `ocr_indexed_count` (respecting dynamic `blur_threshold`, default `75.0`, range `10.0..300.0`).
- **Category & OCR Search Grid (`GET /api/utilities/photos`):** Filters by `category` (`all` | `whatsapp` | `screenshot` | `document` | `blurry`), `q` (FTS `plainto_tsquery('english', q)` + `ILIKE` on `extracted_text` and `filename`), `sort` (`date` | `size`), `order` (`desc` | `asc`), `blur_threshold`, `limit` (`1..500`, UI `PAGE_SIZE = 100`), `offset`. Returns `ocr_snippet` (first `240` chars).
- **Per-Photo OCR Lookup (`GET /api/photos/{photo_id}/ocr`):** Used by `PhotoLightbox.tsx` to display extracted text & confidence (returns `{ photo_id, text: "", confidence: 0.0 }` when no row exists).
- **Background Scan Worker (`UtilitiesBackfillService`):** Started via `POST /api/utilities/scan` (`{ force: boolean }`), polled via `GET /api/utilities/status`, cancelled via `POST /api/utilities/cancel`. Runs on a daemon thread (`kwikpic-utilities-backfill`) in keyset-paginated batches of `100` (`WHERE id > last_id`). Resolves image path in priority order: `previews/{id}.webp` -> original `path` -> `thumbs/{id}.jpg`.
- **URL State Sync:** `UtilitiesClient.tsx` syncs `category`, `sort`, `order`, `blur`, and debounced `q` via `window.history.replaceState`.

## C. Business Logic & Key Formulas

### 1. Classification Precedence (`classify_photo_utility`)
Constants: `BLUR_THRESHOLD = 75.0`. Evaluated strictly in order:
1. **`whatsapp`:**
   - Filename matches `(^|[-_])wa\d{3,}|^(img|vid|aud|ptt)-\d{8}-wa\d+` (case-insensitive) or contains `"whatsapp"`, OR
   - Path (with `\` normalized to `/`) contains `"/whatsapp"`, OR
   - EXIF `software` contains `"whatsapp"`.
2. **`screenshot`:**
   - Filename starts with `"screenshot"` / `"screen shot"` or contains `"screenshot"`, OR
   - EXIF `software` contains `"screenshot"` or `"screencapture"`, OR
   - `(ext == ".png" or format == "png")` AND no `camera_make`/`camera_model` AND `width >= 300` AND `height >= 300`.
3. **`document`:**
   - Extracted OCR text satisfies `len(stripped) >= 25` AND `len(stripped.split()) >= 5` AND `confidence >= 0.45`.
4. **`blurry`:**
   - `blur_score is not None and blur_score < blur_threshold`.
5. Otherwise `None` (normal photo).

### 2. Patch-Aware Laplacian Blur Score (`compute_image_blur_score`)
- Loads grayscale via `cv2.imread`; if `max(h, w) > 480`, resizes long edge to `480px` (`cv2.INTER_AREA`).
- If `h >= 90 and w >= 90`: divides image into a `3×3` grid, computes `cv2.Laplacian(patch, cv2.CV_64F).var()` on each patch, sorts descending, and returns `round(mean(top_2_patches), 3)` so sharp subjects with shallow bokeh are not misflagged as blurry.
- Otherwise returns `round(cv2.Laplacian(img, cv2.CV_64F).var(), 3)`.

### 3. Cross-Platform Local OCR (`extract_text_local`)
- **macOS (`_VISION_AVAILABLE`):** `pyobjc-framework-vision` (`VNRecognizeTextRequest` with `VNRequestTextRecognitionLevelAccurate` and `usesLanguageCorrection = True`). Averages `obs.topCandidates_(1)[0].confidence()`.
- **Windows / Linux (`_RAPIDOCR_AVAILABLE`):** Singleton `rapidocr_onnxruntime.RapidOCR()` guarded by `_rapid_ocr_lock`. Averages box confidence scores.
- Returns `(joined_lines, round(avg_conf, 4))` or `("", 0.0)` on failure/empty text.

### 4. Dynamic Blurry Threshold at Query Time (`db.py`)
Both `get_utilities_summary()` and `list_utility_photos()` match blurry photos dynamically against the requested `blur_threshold`:
```sql
utility_category = 'blurry'
OR (utility_category IS NULL AND overall_blur_score IS NOT NULL AND overall_blur_score < blur_threshold)
```

## D. End-to-End Execution Flow

```mermaid
sequenceDiagram
    participant U as Browser (/utilities)
    participant A as FastAPI (main.py)
    participant W as UtilitiesBackfillService (daemon thread)
    participant OCR as utilities.py (Vision / RapidOCR + OpenCV)
    participant DB as PostgreSQL (photos + photo_ocr GIN)

    U->>A: POST /api/utilities/scan { force }
    A->>A: Clear utilities_summary_cache
    A->>W: start(force)
    loop Batch of 100 (keyset id > last_id)
        W->>DB: get_photos_for_utilities_scan(force, 100, last_id)
        W->>OCR: classify_photo_utility(photo, best_path)
        OCR->>OCR: compute_image_blur_score() + extract_text_local()
        OCR-->>W: (category, blur_score, text, conf)
        W->>DB: upsert_photo_utility_and_ocr()
    end
    U->>A: GET /api/utilities/summary & /api/utilities/photos
    A->>DB: Aggregate counts + GIN FTS / ILIKE query
    A-->>U: UtilitiesSummary & UtilitiesPhotosResponse
```

## E. Key Types & Interfaces

From `frontend/src/types/face-search.ts`:

```typescript
export type UtilityCategory =
  | "all"
  | "whatsapp"
  | "screenshot"
  | "document"
  | "blurry";

export interface UtilitiesSummary {
  whatsapp_count: number;
  whatsapp_bytes: number;
  screenshots_count: number;
  screenshots_bytes: number;
  documents_count: number;
  documents_bytes: number;
  blurry_count: number;
  blurry_bytes: number;
  scanned_count: number;
  ocr_indexed_count: number;
}

export interface UtilitiesStatus {
  status: "idle" | "running" | "completed" | "cancelled" | "error";
  processed: number;
  total: number;
  whatsapp: number;
  screenshots: number;
  documents: number;
  blurry: number;
  ocr_found: number;
  error: string | null;
}

export interface UtilitiesPhotosResponse {
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
  photos: SearchMatch[];
}

export interface PhotoOcrResponse {
  photo_id: number;
  text: string;
  confidence: number;
}
```

## F. Frontend & Backend Implementation

- **Route:** `frontend/src/app/utilities/page.tsx` + `loading.tsx` — SSR `Promise.all([getLibraryStats(), getUtilitiesSummary(), getUtilitiesPhotos(...)])`.
- **Components:** `UtilitiesClient.tsx`, `PhotoLightbox.tsx`, `SelectionDock.tsx`, `ConfirmDeleteModal.tsx`, `PageSkeletons.tsx` (`UtilitiesSkeleton`).
- **Frontend Service & Cache (`frontend/src/lib/utilitiesService.ts`):** `utilities:data` / `utilities:inFlight` (TTL `CACHE_TTLS.statsIdleMs` = 1 hour) and `utilities:photos` / `utilities:photosInFlight` (TTL `CACHE_TTLS.photosMs` = 1 hour, max `300`). Cleared by `invalidateUtilitiesCache()`.
- **Backend Endpoints (`backend/app/main.py`):** `GET /api/utilities/summary` (`utilities_summary_cache`, TTL `60.0s`, bypassed while scan is running), `GET /api/utilities/photos`, `POST /api/utilities/scan`, `GET /api/utilities/status`, `POST /api/utilities/cancel`, `GET /api/photos/{photo_id}/ocr`.
- **Backend Services & DB:** `app/services/utilities.py`, `app/services/utilities_backfill.py`, `app/db.py` (`get_utilities_summary`, `list_utility_photos`, `count_photos_for_utilities_scan`, `get_photos_for_utilities_scan`, `upsert_photo_utility_and_ocr`, `get_photo_ocr`).

## G. Database Structure & Materialized Views

KwikPic uses **`mvs: []` — no PostgreSQL Materialized Views**. Full-text search is accelerated by the PostgreSQL GIN index `idx_photo_ocr_fts`, and summary counts are cached in RAM (`utilities_summary_cache`, `60s` TTL).

| Table | Key Columns & Constraints | Relevant Indexes |
| :--- | :--- | :--- |
| `photos` | `id SERIAL PK`, `utility_category TEXT DEFAULT NULL`, `overall_blur_score DOUBLE PRECISION DEFAULT NULL`, `file_size BIGINT`, `is_locked BOOLEAN DEFAULT FALSE` | `idx_photos_utility_category` (partial `WHERE utility_category IS NOT NULL`), `idx_photos_is_locked` (partial) |
| `photo_ocr` | `photo_id BIGINT PK FK -> photos ON DELETE CASCADE`, `extracted_text TEXT DEFAULT ''`, `confidence REAL DEFAULT 0.0`, `updated_at TIMESTAMPTZ` | `idx_photo_ocr_fts` (`GIN (to_tsvector('english', extracted_text))`) |

## H. Edge Cases, Guardrails & Verification

- **Cross-Platform Packaging:** macOS packages (`pyobjc-framework-vision`, `pyobjc-framework-quartz`) must stay gated with `; sys_platform == 'darwin'`, and `rapidocr-onnxruntime` with `; sys_platform != 'darwin'` in `backend/pyproject.toml`. OS-guarded `try/except` imports at top of `utilities.py` are explicitly permitted.
- **Locked Photos Guard:** `get_utilities_summary()`, `list_utility_photos()`, `count_photos_for_utilities_scan()`, and `get_photos_for_utilities_scan()` filter `is_locked = FALSE`.
- **Path Separators:** `is_whatsapp_candidate()` normalizes `\` to `/` before checking `"/whatsapp"`.
- **Verification Commands:**
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && bun x knip
  cd backend && uv run pytest -v tests/test_utilities.py
  ```

## I. Source Code References

| File | Responsibility |
| :--- | :--- |
| `backend/app/services/utilities.py` | WhatsApp/screenshot/document/blurry rules, 3×3 Laplacian blur score, Apple Vision & RapidOCR |
| `backend/app/services/utilities_backfill.py` | Background daemon worker scanning photos in batches of `100` |
| `backend/app/main.py` | `/api/utilities/*`, `GET /api/photos/{photo_id}/ocr`, `utilities_summary_cache` (`60s`) |
| `backend/app/db.py` | `get_utilities_summary`, `list_utility_photos`, `upsert_photo_utility_and_ocr`, `get_photo_ocr` |
| `frontend/src/app/utilities/page.tsx` | SSR entrypoint for `/utilities` |
| `frontend/src/components/UtilitiesClient.tsx` | Summary cards, category tabs, blur slider, OCR search, scan controls, URL sync |
| `frontend/src/lib/utilitiesService.ts` | `React.cache` + `getGlobalCache` for summary and paginated utility photos |
| `frontend/src/types/face-search.ts` | `UtilityCategory`, `UtilitiesSummary`, `UtilitiesStatus`, `UtilitiesPhotosResponse`, `PhotoOcrResponse` |
