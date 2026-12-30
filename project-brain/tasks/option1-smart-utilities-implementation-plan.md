# Implementation Plan: Option 1 — Smart Utilities & Local OCR (`/utilities`)

> **Status:** Ready to Implement  
> **Goal:** Add a dedicated **Utilities** hub (`/utilities`) that automatically detects **Screenshots**, **Documents & Receipts**, and **Blurry Photos** for one-click cleanup, and extracts **100% local OCR text** so receipts, invoices, IDs, and notes are searchable and copyable directly from `PhotoLightbox`.

---

## 1. Environment & Dependency Setup
- Already available in `backend/.venv`: `cv2` (OpenCV), `PIL` (Pillow), `numpy`, `onnxruntime` (`ClipEngine`).
- Install native macOS Apple Silicon OCR (`VNRecognizeTextRequest`):
  ```bash
  cd /Users/dishen/Downloads/kwikpic/backend && uv add pyobjc-framework-Vision pyobjc-framework-Quartz
  ```
  *(Runs 100% locally on Apple Neural Engine with zero external model downloads; gracefully falls back to empty OCR text if run on non-macOS CI).*

---

## 2. Database Schema & Methods (`backend/app/db.py`)

### Schema Additions (`init_schema`)
```sql
ALTER TABLE photos ADD COLUMN IF NOT EXISTS utility_category TEXT DEFAULT NULL;
-- Values: 'screenshot' | 'document' | 'blurry' | NULL
ALTER TABLE photos ADD COLUMN IF NOT EXISTS overall_blur_score DOUBLE PRECISION DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_photos_utility_category
    ON photos (utility_category) WHERE utility_category IS NOT NULL;

CREATE TABLE IF NOT EXISTS photo_ocr (
    photo_id BIGINT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
    extracted_text TEXT NOT NULL DEFAULT '',
    confidence REAL NOT NULL DEFAULT 0.0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_photo_ocr_fts
    ON photo_ocr USING GIN (to_tsvector('english', extracted_text));
```

### `Database` Methods
- `get_utilities_summary() -> dict`:
  - Returns `{ screenshots_count, screenshots_bytes, documents_count, documents_bytes, blurry_count, blurry_bytes, ocr_indexed_count }` (strictly filtering `is_locked = FALSE`).
- `list_utility_photos(category: str = "all", q: str | None = None, sort_by: str = "date", order: str = "desc", limit: int = 100, offset: int = 0) -> dict`:
  - Filters `p.is_locked = FALSE`, `utility_category` (`screenshot` / `document` / `blurry` / `IS NOT NULL`), and optional OCR text search (`to_tsvector('english', o.extracted_text) @@ plainto_tsquery('english', %s)` OR `o.extracted_text ILIKE %s` for short/partial tokens like invoice numbers).
- `get_photos_for_utilities_scan(force: bool = False, limit: int = 500) -> list[dict]`:
  - Fetches photos where `utility_category IS NULL` (or all non-locked photos when `force=True`) along with `path`, `filename`, `width`, `height`, `software`, `camera_make`, `camera_model`.
- `upsert_photo_utility_and_ocr(photo_id: int, category: str | None, blur_score: float, extracted_text: str, confidence: float) -> None`.
- `get_photo_ocr(photo_id: int) -> dict | None`.

---

## 3. Backend Classification & OCR Services

### [NEW] `backend/app/services/utilities.py`
1. **`is_screenshot_candidate(photo: dict) -> bool`:**
   - Checks `filename` prefix (`Screenshot`, `Screen Shot`, `Screen_Recording`), `software` EXIF tag (`Screenshot`, `macOS`, `iOS`), or PNG files lacking `camera_make` / `camera_model` with standard screen resolutions/aspect ratios.
2. **`compute_image_blur_score(image_path: Path) -> float`:**
   - Reads the `480px` thumbnail (or original/preview) in grayscale via `cv2.imread(..., cv2.IMREAD_GRAYSCALE)` and computes `float(cv2.Laplacian(gray, cv2.CV_64F).var())`.
   - Photos below `BLUR_THRESHOLD = 18.0` (and not already classified as screenshot/document) are flagged `blurry`.
3. **`classify_document_with_clip(clip_engine, photo_embedding) -> bool`:**
   - Reuses `ClipEngine` text embeddings for prompts (`"a photo of a paper document, receipt, invoice, or printed text"`, `"a photo of people, nature, food, or everyday life"`) to detect documents/receipts with zero extra model load.
4. **`extract_text_macos_vision(image_path: Path) -> tuple[str, float]`:**
   - Uses `Vision.VNRecognizeTextRequest` (`accurate` recognition level) on macOS to extract readable text + average confidence; returns `("", 0.0)` if `Vision` is unavailable or image has no text.

### [NEW] `backend/app/services/utilities_backfill.py`
- Thread-safe background worker (`UtilitiesBackfillService`) patterned after `ClipBackfillService`:
  - `start(force: bool = False)` / `cancel()` / `status_dict()` (`status`, `processed`, `total`, `screenshots`, `documents`, `blurry`, `error`).

---

## 4. Backend FastAPI Endpoints (`backend/app/main.py`)
- `GET /api/utilities/summary` → counts + reclaimable bytes per category.
- `GET /api/utilities/photos` → paginated utility photos + OCR search (`category`, `q`, `sort`, `order`, `limit`, `offset`).
- `POST /api/utilities/scan` → starts background scan (`{ force: bool }`).
- `GET /api/utilities/status` → live progress `{ status, processed, total, ... }`.
- `GET /api/photos/{photo_id}/ocr` → `{ photo_id, text, confidence }` (respects `is_locked` session guard!).

---

## 5. Frontend Implementation (`frontend/`)

### Types & API (`src/types/`, `src/lib/api.ts`)
- **`types/face-search.ts`:** `UtilitiesSummary`, `UtilitiesStatus`, `UtilitiesPhotosResponse`, `PhotoOcrResponse`.
- **`types/components.ts`:** `UtilitiesClientProps`.
- **`lib/api.ts`:** `fetchUtilitiesSummary`, `fetchUtilitiesPhotos`, `startUtilitiesScan`, `fetchUtilitiesStatus`, `fetchPhotoOcr` (all wired through `throwApiError` so any failure triggers a toast).

### Routes, Skeleton & Components
- **`Sidebar.tsx`:** Add `{ href: "/utilities", label: "Utilities", icon: ScanText }`.
- **`src/components/PageSkeletons.tsx`:** Add `UtilitiesSkeleton` (sidebar rail + 3 category summary cards + search bar + photo grid).
- **`src/app/utilities/page.tsx` + `loading.tsx`:** Parallel SSR `Promise.all([getLibraryStats(), getUtilitiesSummary()])`.
- **`src/components/UtilitiesClient.tsx`:**
  - **3 Category Summary Cards:** `Screenshots`, `Documents & Receipts`, `Blurry Photos` (clickable tabs showing count + GB/MB, plus `All` tab).
  - **OCR Text Search Bar:** Searches inside `photo_ocr.extracted_text` (`"invoice"`, `"flight"`, `"total"`).
  - **Date / Size Sort + URL Params:** `?category=...&q=...&sort=date|size&order=desc|asc`.
  - **`Scan Library` Button:** Starts `POST /api/utilities/scan`, polls `/api/utilities/status` with live progress bar, and fires `toast.success(...)` on completion.
  - **`PhotoTimelineView` + `SelectionDock` + `PhotoLightbox`:** Shift+click multi-select, `Add to Album`, `Hide`, `Download ZIP`, `Delete`.
- **`src/components/PhotoLightbox.tsx`:**
  - Add **`Copy Text`** (`ScanText`) button when OCR text exists for the active photo, opening a compact side/bottom text panel with one-click clipboard copy + toast confirmation.

---

## 6. Verification Plan

### Automated Tests
1. **Backend (`pytest`):** Add `backend/tests/test_utilities.py`:
   - Test `is_screenshot_candidate`, `compute_image_blur_score` (sharp vs synthetic Gaussian-blurred image), `photo_ocr` FTS/partial search, `is_locked = FALSE` isolation, and `/api/utilities/summary` + `/api/utilities/photos`.
   ```bash
   cd /Users/dishen/Downloads/kwikpic/backend && .venv/bin/pytest tests/test_utilities.py -v
   ```
2. **Frontend:**
   ```bash
   cd /Users/dishen/Downloads/kwikpic/frontend && npx tsc --noEmit && npm run lint && bun x knip
   ```

### Manual Verification
1. Open `/utilities` → click **`Scan Library`** → confirm progress bar updates and summary cards populate with Screenshots, Documents & Receipts, and Blurry Photos.
2. Type a word from a receipt/screenshot into the OCR search bar → verify matching photo appears and **`Copy Text`** in `PhotoLightbox` copies the text.
3. Select blurry photos or old screenshots → delete them and confirm storage stats update.
