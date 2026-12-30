# New Feature Proposal & Implementation Plan for KwikPic

## 1. Audit of Already-Implemented Features (Verified in Codebase)
The following features are **already built** in KwikPic and excluded from new proposals:
1. **Face Search (`/`)** — Reference photo/camera search, multi-face & hybrid filters, adjustable threshold slider.
2. **Gallery & Favorites (`/photos`, `/favorites`)** — Paginated timeline, folder/storage filters, **Local CLIP Semantic Search**, Date & File Size sorting (`?sort=size|date&order=desc|asc`).
3. **Custom Albums (`/albums`, `/albums/[id]`)** — Create/rename/delete albums, `+ Add to Album` from multi-select, Set Cover, ZIP download.
4. **Daily Rotating Memories (`/memories`, `/memories/[id]`, `/memories/[id]/preview`)** — 4-column grid, 5s Google Photos-style Story Player with previous/next peeks, next-day expiration of viewed memories, and Save-to-keep.
5. **People & Suggested People (`/people`, `/people/[id]`)** — Named people, multi-person Groups, pinned faces, auto-clustered unnamed faces (`Suggested People`).
6. **Places Map (`/places`)** — Interactive GPS map clustering & viewport photo grid.
7. **Duplicate Cleaner (`/culling`)** — Burst & cross-folder exact/CLIP duplicate detection, `Re-scan All`, Best Shot scoring, Size & Date sorting.
8. **Hidden Photos (`/locked`)** — PIN-protected vault, app-wide `is_locked = FALSE` isolation, single/bulk `Hide`, and active-page-only auto-lock.
9. **Google Photos Sync (`/google-photos`)** — OAuth Picker + Takeout ZIP importer with real-time progress.
10. **Photo Library & Smart Previews (`/library`)** — Local/external folder scanner & 2048px WebP offline previews.
11. **Global UX Infrastructure** — Global Toast error/success system, Shift+click range selection, Lightbox with Finder reveal, zoom, and face tagging.

---

## 2. Candidate New Features (From Google Photos, Apple Photos, Immich & PhotoPrism Research)

| Option | Feature | Inspiration | Value to KwikPic | Effort |
|---|---|---|---|---|
| **1 (Recommended)** | **Smart Utilities: Documents, Receipts, Screenshots, Blur Cleanup & Local OCR** (`/utilities`) | Google Photos *Documents & Storage Manager*, Apple Photos *Utilities & Live Text*, Immich *OCR* | Finds clutter (old screenshots, blurry shots) to free space AND makes receipts/documents/IDs **text-searchable & copyable** 100% locally | Medium |
| **2** | **Library Insights & Camera/Storage Analytics** (`/insights`) | PhotoPrism *Metadata Analytics*, Google One *Storage Breakdown* | Visualizes `file_size`, `camera_model`, `lens_model`, `focal_length`, `iso`, formats, and shooting heatmaps already stored in `kwikpic.photos` | Low–Med |
| **3** | **Side-by-Side Photo Compare** (`/compare` / Lightbox mode) | Lightroom / PhotoPrism *Compare View* | Synchronized dual/quad zoom + EXIF & sharpness diff to pick between 2–4 similar shots | Low–Med |
| **4** | **Trash / Recycle Bin** (`/trash`) | Google Photos / Apple Photos *Recently Deleted* | 30-day soft-delete safety net with Restore & Empty Trash (already sketched in `next-features-roadmap.md`) | Low–Med |

---

## 3. Deep Implementation Plan: Option 1 — Smart Utilities & Local OCR (`/utilities`)

### Goal Description
Add a dedicated **Utilities** hub (`/utilities`) that automatically surfaces **Screenshots**, **Documents & Receipts**, and **Blurry Photos** for fast cleanup or lookup, plus **100% local OCR text extraction** so users can search and copy text directly from receipts, notes, IDs, and screenshots in `PhotoLightbox`.

---

### Proposed Changes

#### A. Database Schema (`backend/app/db.py`)
Extend `photos` and add `photo_ocr`:
```sql
ALTER TABLE photos ADD COLUMN IF NOT EXISTS utility_category TEXT DEFAULT NULL;
-- Values: 'screenshot' | 'document' | 'blurry' | NULL
ALTER TABLE photos ADD COLUMN IF NOT EXISTS overall_blur_score DOUBLE PRECISION DEFAULT NULL;

CREATE TABLE IF NOT EXISTS photo_ocr (
    photo_id BIGINT PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
    extracted_text TEXT NOT NULL DEFAULT '',
    confidence REAL DEFAULT 0.0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_photo_ocr_trgm_or_fts
    ON photo_ocr USING GIN (to_tsvector('english', extracted_text));
```

#### B. Local Classification & OCR Service (`backend/app/services/utilities.py`) [NEW]
1. **Screenshots Detector (Zero-ML, Instant):**
   - Matches PNG/HEIC/JPG files with screen aspect ratios / EXIF `software` tags (`"Screenshot"`, `"macOS"`, `"iOS"`, `"Android"`) or filename patterns (`Screenshot*`, `Screen Shot*`, `IMG_*` PNGs without camera make/model).
2. **Image-Wide Blur Scorer (`compute_image_blur_score`):**
   - Computes Laplacian variance on the `480px` thumbnail / preview using OpenCV (`cv2.Laplacian(..., cv2.CV_64F).var()`) for photos with no camera motion-blur metadata; flags photos below threshold (e.g. `< 18.0`) as `blurry`.
3. **Documents & Receipts Detector (CLIP Zero-Shot + Local OCR):**
   - Uses KwikPic's already-loaded `ClipEngine` against text prompts (`"a photo of a paper document, receipt, invoice, or printed text"`, `"a screenshot of text or app screen"`) AND/OR macOS Vision OCR (`VNRecognizeTextRequest` via `pyobjc-framework-Vision`, or `tesseract` fallback) to extract `extracted_text` locally on Apple Silicon!
4. **Background Backfill Service:**
   - Runs lazily in background (or on-demand via `POST /api/utilities/scan`) with live progress polling (`GET /api/utilities/status`).

#### C. Backend API Endpoints (`backend/app/main.py`)
- `GET /api/utilities/summary`: Returns counts & reclaimable bytes for `{ screenshots, documents, blurry, ocr_indexed }` (filtering `is_locked = FALSE`).
- `GET /api/utilities/photos?category=screenshots|documents|blurry|all&q=...&limit=100&offset=0`: Paginated list of utility photos, optionally filtered by full-text OCR query `q` (`to_tsvector` / `ILIKE`).
- `POST /api/utilities/scan`: Starts/re-runs local classification + OCR backfill across library.
- `GET /api/utilities/status`: Progress `{ status, processed, total }`.
- `GET /api/photos/{photo_id}/ocr`: Returns `{ photo_id, text }` for `PhotoLightbox` Live Text copy.

#### D. Frontend UI (`frontend/`)
- **`Sidebar.tsx`:** Add `{ href: "/utilities", label: "Utilities", icon: Wrench }` (or `ScanText`).
- **`src/app/utilities/page.tsx` + `loading.tsx`:** Route-scoped SSR + `UtilitiesSkeleton`.
- **`src/components/UtilitiesClient.tsx`:**
  - **Summary Cards Row:** `Documents & Receipts`, `Screenshots`, `Blurry Photos` (showing count + total MB/GB).
  - **OCR Text Search Bar:** Instant search inside extracted text of documents/receipts/screenshots.
  - **Photo Grid + `SelectionDock`:** Shift+click multi-select, `Hide`, `Add to Album`, `Download ZIP`, `Delete` (freeing space from old screenshots & blurry shots).
- **`src/components/PhotoLightbox.tsx`:**
  - Add a **`Copy Text`** (`ScanText`) button when `photo_ocr` text exists for the photo, opening a collapsible text drawer to copy receipt/document text in 1 click.

---

## Verification Plan

### Automated Tests
1. **Backend (`pytest`):** Test screenshot/blur classification, `photo_ocr` FTS search (`"invoice"`), `is_locked = FALSE` isolation, and `/api/utilities/summary` + `/api/utilities/photos`.
2. **Frontend:**
   ```bash
   cd /Users/dishen/Downloads/kwikpic/frontend && npx tsc --noEmit && npm run lint && bun x knip
   ```

### Manual Verification
1. Open `/utilities` → click **`Scan Library`** → confirm Screenshots, Documents & Receipts, and Blurry Photos populate with counts and sizes.
2. Search a word visible in a receipt/screenshot → verify matching photo appears and **`Copy Text`** in `PhotoLightbox` copies the recognized text.
3. Select old screenshots/blurry photos → delete or hide them and confirm reclaimable space updates.
