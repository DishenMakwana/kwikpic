# Implementation Plan: Option B — Dominant Color & Mood Search (Gallery Integration)

> **Status:** Ready for Review  
> **Feature Origin:** Option B from [`project-brain/tasks/next-feature-candidates.md`](./next-feature-candidates.md)  
> **Primary Surface:** Gallery (`/photos?color=...`), Semantic Search (`/api/search/semantic?color=...`), Favorites (`/favorites`), and `PhotoLightbox`  
> **Goal:** Bring PhotoPrism-style **Dominant Color & Mood filtering** into KwikPic's Gallery—extracting each photo's top perceptual color palette locally from existing thumbnails so users can filter by swatches (*Gold/Haldi, Red, Pink, Orange, Emerald, Teal, Sky Blue, Purple, Earth/Brown, Bright/White, Monochrome/B&W*), combine colors with text search, and click any photo's palette swatch in Lightbox to find visually similar color moods.

---

## 1. Research & Codebase Audit

### 1.1 PhotoPrism Color Indexing Architecture
- **Why RGB averages fail:** Averaging all pixels turns a red-and-green photo into muddy brown. PhotoPrism avoids this by quantizing a downsampled thumbnail into dominant clusters, converting RGB → perceptual **CIELAB / HSV**, and indexing both **exact hex** and **named perceptual color buckets** (`gold`, `red`, `emerald`, `sky`, `monochrome`, etc.).
- **Monochrome / B&W Detection:** Photos where `max(R,G,B) - min(R,G,B)` (saturation) stays low across >92% of pixels are tagged `monochrome` so users can instantly surface black-and-white or moody desaturated shots.

### 1.2 KwikPic Codebase Integration Points
1. **Source Selection (Internal Originals vs. External Thumbnails):**
   - **`storage_type = 'internal'`:** Extract dominant colors directly from the **actual original photo on disk** (`photos.path`, downsampled in memory to `64×64` for fast ~5 ms extraction, with `480px` thumbnail fallback if the original is missing).
   - **`storage_type = 'external'`:** Extract directly from the **existing `480px` local thumbnail** (`resolved_thumb_dir / f"{photo_id}.jpg"`) so external-drive libraries index reliably even when the drive is disconnected.
2. **Gallery Listing & Search (`backend/app/main.py` & `backend/app/db.py`):**
   - `GET /api/photos` calls `db.list_photos(limit, offset, order, sort_by, folder_id, favorites_only, storage_type)`.
   - `GET /api/search/semantic` combines CLIP similarity with filters (`folder_id`, `min_score`).
   - Adding `color: str | None` (comma-separated bucket slugs, e.g. `gold` or `gold,red`) to both endpoints lets color filtering work seamlessly during **normal Gallery browsing**, **Favorites**, **Size/Date sorting**, and **Semantic Search**.
3. **Frontend Gallery (`SyncedPhotosView.tsx` & `src/app/photos/page.tsx`):**
   - `photos/page.tsx` already parses URL searchParams (`folder`, `storage`, `sort`, `order`) for SSR preloading—extending it with `color` makes `/photos?color=gold` shareable, bookmarkable, and SSR-fast.

---

## 2. Perceptual Color Taxonomy (12 Swatches)

| Bucket Slug | Display Label | Swatch Hex | Hue / Saturation / Value Mapping (HSV) |
|---|---|---|---|
| `red` | Red / Crimson | `#ef4444` | `H ∈ [345°, 360°) ∪ [0°, 12°]`, `S ≥ 0.25`, `V ≥ 0.20` |
| `orange` | Orange / Terracotta | `#f97316` | `H ∈ (12°, 32°]`, `S ≥ 0.28`, `V ≥ 0.25` |
| `gold` | Gold / Haldi | `#eab308` | `H ∈ (32°, 56°]`, `S ≥ 0.25`, `V ≥ 0.30` |
| `emerald` | Emerald / Green | `#10b981` | `H ∈ (56°, 155°]`, `S ≥ 0.20`, `V ≥ 0.18` |
| `teal` | Teal / Cyan | `#06b6d4` | `H ∈ (155°, 195°]`, `S ≥ 0.20`, `V ≥ 0.20` |
| `sky` | Sky / Blue | `#3b82f6` | `H ∈ (195°, 255°]`, `S ≥ 0.20`, `V ≥ 0.20` |
| `indigo` | Purple / Violet | `#8b5cf6` | `H ∈ (255°, 305°]`, `S ≥ 0.20`, `V ≥ 0.20` |
| `pink` | Pink / Magenta | `#ec4899` | `H ∈ (305°, 345°)`, `S ≥ 0.22`, `V ≥ 0.25` |
| `brown` | Earth / Brown | `#92400e` | `H ∈ [12°, 50°]`, `S ≥ 0.18`, `V ∈ [0.10, 0.45)` |
| `white` | Bright / White | `#f4f4f5` | `S < 0.14`, `V ≥ 0.78` |
| `monochrome` | B&W / Monochrome | `#52525b` | Mean `S < 0.12` (or >90% low-saturation pixels) |
| `dark` | Dark / Night | `#18181b` | `V < 0.18` across dominant clusters |

---

## 3. Backend Implementation Plan

### 3.1 Database Schema (`backend/app/db.py`)
Extend `photos` with color columns + GIN index:
```sql
ALTER TABLE photos
    ADD COLUMN IF NOT EXISTS primary_color TEXT DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS dominant_colors TEXT[] DEFAULT NULL,
    ADD COLUMN IF NOT EXISTS color_palette_hex TEXT[] DEFAULT NULL;

CREATE INDEX IF NOT EXISTS idx_photos_dominant_colors_gin
    ON photos USING GIN (dominant_colors);
CREATE INDEX IF NOT EXISTS idx_photos_primary_color
    ON photos (primary_color)
    WHERE primary_color IS NOT NULL;
```

### 3.2 Color Extraction Service (`backend/app/services/colors.py` [NEW])
- `resolve_color_source_path(photo: dict, thumb_dir: Path) -> Path | None`:
  - If `photo["storage_type"] == "internal"` and `Path(photo["path"]).exists()`, use the **actual original photo** (`Path(photo["path"])`).
  - Otherwise (for `storage_type == "external"`, or if internal original is missing), use the **existing `480px` thumbnail** (`thumb_dir / f"{photo_id}.jpg"`).
- `extract_photo_colors(image_path: Path) -> dict`:
  1. Opens source image (`load_image_rgb` / Pillow with EXIF orientation, supporting JPEG/HEIC/RAW/PNG/WEBP), resizes to `64×64` RGB (`4,096` pixels).
  2. Converts to HSV via vectorized NumPy/colorsys; checks monochrome ratio (`S < 0.12`).
  3. Runs fast Pillow `Image.quantize(colors=6, method=Image.Quantize.MEDIANCUT)` to get top weighted clusters.
  4. Maps clusters (filtering tiny `<8%` noise clusters) to up to 3 unique bucket slugs (`dominant_colors`), top slug (`primary_color`), and top 3 hex codes (`color_palette_hex`, e.g. `["#EAB308", "#DC2626", "#1F2937"]`).
- `ColorBackfillService` (matching `ClipBackfillService` pattern in `backend/app/services/`):
  - Queries `id, path, storage_type` for photos where `dominant_colors IS NULL AND is_locked = FALSE` in batches of 200, resolving original vs thumbnail per `storage_type`.
  - Exposes `start()`, `cancel()`, `status_dict()` (`status`, `processed`, `total`, `indexed_photos`, `pending_photos`).
  - Also hooks `extract_photo_colors` into `indexer.py` during indexing (using original for internal, thumbnail for external) so future imports are indexed automatically.

### 3.3 DB Queries & API Endpoints (`backend/app/db.py` & `backend/app/main.py`)
- **Update `db.list_photos(...)` & `GET /api/photos`:**
  - Add optional `colors: list[str] | None = None` (`color: str | None = Query(default=None)`).
  - SQL predicate: `AND dominant_colors && %s::TEXT[]` (overlap any selected swatch) or `primary_color = %s`.
  - Also return `color_palette_hex` and `primary_color` on photo items so Gallery & Lightbox can display subtle palette dots if desired.
- **Update `GET /api/search/semantic`:**
  - Add optional `color: str | None = Query(default=None)` so users can search `"car"` + select **Black/Dark** or `"flower"` + **Gold** to eliminate false-color matches!
- **New Color Endpoints (`backend/app/main.py`):**
  - `GET /api/colors/summary?folder_id=...&favorites_only=...`: Returns `{ indexed_photos, pending_photos, swatches: [{ slug, label, hex, count }] }` (filtering `is_locked = FALSE`).
  - `POST /api/colors/backfill`: Starts background color extraction across existing thumbnails.
  - `GET /api/colors/status`: Live backfill progress.
  - `POST /api/colors/cancel`: Cancels running backfill.

### 3.4 Backend Tests (`backend/tests/test_colors.py` [NEW])
- Generate synthetic solid/bi-color PIL images (pure gold, red+green, grayscale B&W, dark night) and verify `extract_photo_colors()` classifies `gold`, `["red", "emerald"]`, `monochrome`, and `dark`.
- Verify `GET /api/photos?color=gold` returns only matching visible photos (`is_locked = FALSE`).
- Verify `GET /api/colors/summary` counts exclude `is_locked = TRUE`.

---

## 4. Frontend Implementation Plan (`frontend/`)

### 4.1 Types & API (`frontend/src/types/face-search.ts`, `frontend/src/lib/api.ts`, `frontend/src/lib/photosService.ts`)
- Add `primary_color?: string | null` and `color_palette_hex?: string[] | null` to `SearchMatch`.
- Add `ColorSwatchSummary`, `ColorSummaryResponse`, `ColorBackfillStatus` types.
- Extend `getPhotosPage(...)` and `semanticSearch(...)` with `color?: string | null` (comma-separated slugs).
- Add `fetchColorSummary()`, `startColorBackfill()`, `fetchColorBackfillStatus()`.

### 4.2 Gallery Swatch Bar (`frontend/src/components/ColorFilterBar.tsx` [NEW] + `SyncedPhotosView.tsx`)
- Render a sleek, compact horizontal **Color & Mood Swatch Bar** directly below the Gallery header (or toggled via a `Palette` button next to the search bar):
  - Shows the 12 circular color dots (`20px`) with subtle ring highlight when selected, hover tooltip (`Gold / Haldi · 1,240`), and multi-select support (click to toggle, `Clear` pill when active).
  - If `pending_photos > 0`, shows a compact **`Index Colors (X pending)`** button with live progress bar.
  - Syncs selected colors to URL query param `?color=gold,red` in `SyncedPhotosView.tsx` and `src/app/photos/page.tsx` (SSR preload!).

### 4.3 Lightbox Palette Strip (`frontend/src/components/PhotoLightbox.tsx`)
- Display the photo's extracted 3-color palette dots (`color_palette_hex`) in the bottom metadata bar.
- Clicking a dot navigates to `/photos?color=<primary_color>` (or closes lightbox and applies the color filter in Gallery) for 1-click **"More photos with this color mood"** discovery.

---

## 5. Verification Plan

1. **Backend:** `cd backend && .venv/bin/pytest tests/test_colors.py -v`
2. **Frontend Static Checks:** `cd frontend && npx tsc --noEmit && npm run lint && bun x knip`
3. **Browser E2E:**
   - Open `/photos` → click **`Index Colors`** → confirm progress completes and swatch counts populate.
   - Click **Gold / Haldi** swatch → verify `/photos?color=gold` filters Gallery to golden/yellow photos and persists on reload.
   - Combine semantic search `"flower"` + **Orange** or **Gold** swatch → verify filtered results match both semantics and color.
   - Open a photo in `PhotoLightbox` → verify its 3-color palette swatches appear in the metadata bar.
