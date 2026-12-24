# KwikPic — Local AI Photo & Face Studio

KwikPic is a privacy-first, local AI photo organization, face search, analytics, and creative studio built for macOS (Apple Silicon CoreML) with **Next.js 16**, **FastAPI**, **InsightFace (`antelopev2`)**, **CLIP (`clip-vit-base-patch32`)**, and **PostgreSQL**.

Index your local photo folders (`.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`, `.heif`, `.dng`), search across tens of thousands of faces and scenes in milliseconds, organize smart & manual albums, explore GPS maps and camera insights, clean duplicates/blurry clutter, and build collages or Full HD slideshow videos—without uploading a single photo to the cloud.

---

## Features In Depth

### 1. Browse & Search

- **AI Face Search (`/`)**
  - **High-Recall Detection (`antelopev2`)**: Uses InsightFace `antelopev2` (`SCRFD-10GF` detector + `glintr100` ResNet-100 512-D embeddings) accelerated by ONNX Runtime `CoreMLExecutionProvider` with CPU fallback.
  - **2×2 Tiled High-Res Detection**: Runs `1600×1600` detection plus overlapping `2×2` tiles (`15%` overlap + IoU NMS deduplication) on photos `>= 2000px` so small or distant faces in wide group shots are captured accurately.
  - **Sub-10ms Vectorized & Hybrid Search**: Combines an in-memory L2-normalized NumPy matrix (`matrix @ q`) with precomputed `person_photo_matches` SQL hits, supporting multi-face intersection (`All Faces`) and multi-occurrence collage detection.
  - **Camera Capture & RAW/HEIC Upload**: Drag-and-drop portraits or capture via browser webcam (`getUserMedia` with mirror toggle and camera switching). `.dng` (via macOS `sips`) and `.heic`/`.heif` uploads are auto-converted via `POST /api/preview` and downscaled client-side if `> 4 MB`.
  - **Views & Sorting**: Justified **Timeline** (date-grouped edge-to-edge rows with year headings and hover match %), **Masonry**, and **Grid** layouts with `Face Boxes` toggle and `Date` / `Similarity` sorting synced to URL params.

- **Gallery (`/photos`) & Favorites (`/favorites`)**
  - **Google Photos-Style Justified Timeline**: Infinite-scroll paginated timeline (`200`/page) with `Date` or `File Size` sorting (`asc`/`desc`), searchable **All Folders** dropdown, and **Internal / External** storage filter.
  - **Local Semantic AI Search (`Xenova/clip-vit-base-patch32`)**: Search naturally (e.g., *"Dishen in haldi"*, *"black car"*, *"Dec 2024"*) using local ONNX CLIP embeddings + structured query parsing (people, dates, cameras, objects, and contrastive attribute reranking) with **Strict / Balanced / Broad** precision modes.
  - **Bulk Selection Dock**: Multi-select or range-select (`Shift+Click`) photos to **Favorite**, **Download ZIP**, **Add to Album**, **Open in Studio**, or **Delete to Trash**.

- **People & Unassigned Face Clustering (`/people`, `/people/[id]`)**
  - **Saved People & Couple/Group Timelines**: Grid of saved face avatars with pin-to-top (`is_pinned`), inline rename, and **Couple / Group** creation (`2×1`, `2×2`, `3×2`, `3×3` composite avatars up to 9 members).
  - **Face Clustering**: Discovers recurring unnamed faces across your library so you can name new people or dismiss noise clusters in one click.
  - **Per-Person Controls**: SQL-paginated timelines (`100`/page), folder filter showing only folders containing that person, per-person similarity threshold (default `0.55`), **Add Reference** (multi-photo embedding averaging), **Re-run Matching**, `Face Boxes` toggle, and `Newest` / `Oldest` sort.

- **Places Map (`/places`)**
  - Interactive Leaflet/OpenStreetMap map clustering GPS-tagged photos from EXIF coordinates, filterable by **Folder** and **Person**, with click-to-inspect photo grids for any map area.

- **Explore Scenes & Things (`/explore`, `/explore/[slug]`)**
  - Local CLIP zero-shot classification across **12 curated categories** (Weddings & Ceremonies, Portraits & People, Travel & Landscapes, Food & Dining, Night & Celebrations, Architecture, Nature, etc.) with infinite scroll, `Relevance` / `Date` / `Size` sorting, folder filter, and background CLIP backfill.

---

### 2. Curated & Collections

- **Daily Rotating Memories (`/memories`, `/memories/[id]/preview`, `/memories/[id]`)**
  - Automatically curates thematic stories and "On This Day" / trip collections from your library.
  - **Daily Rotation**: Tracks `seen`, `saved`, and `dismissed` state in PostgreSQL so viewed memories rotate out the next day to surface fresh stories, while **Saved** memories stay pinned.
  - Includes a dedicated **Memory Preview** route (`/memories/[id]/preview`), interactive **Story Modal**, and full **Memory Photo Grid** (`/memories/[id]`).

- **Albums & Smart Rule-Based Albums (`/albums`, `/albums/[id]`)**
  - **Custom Albums**: Create collections, set custom cover photos, add/remove photos, and export entire albums as `.zip` archives.
  - **Smart Rule-Based Albums**: Define live dynamic rules (`Match All` / `Match Any`) across **Folders**, **People**, **Camera Models**, **Favorites Only**, **Date Range**, **Minimum File Size (MB)**, and **Minimum Megapixels** with live preview before saving.

- **Best Shots (`/best-shots`)**
  - Automated aesthetic and technical quality scoring combining sharpness, exposure balance, colorfulness, and facial quality signals (eyes open, smile/pose, framing) to highlight the strongest photos in any folder or across the library.

---

### 3. Create (Collage & Slideshow Video)

- **Collage Studio (`/collage`)**
  - **Interactive Slot Editor**: Click any photo slot to focus it (dimming others) and **Edit** (in-frame pan, `1×–3×` zoom, Brightness, Contrast, Saturation), **Replace**, **Rotate** (`0°/90°/180°/270°`), or **Reset**. Drag any photo onto another slot to swap positions while keeping each photo's adjustments.
  - **Layouts & Stepper**: `- N +` slot count stepper (`1–9` photos) and visual wireframe strip for **Grid**, **Bento**, **Split**, **Editorial**, **Polaroid**, and **Filmstrip** layouts, plus **Theme** (`Midnight`, `Cream`, `Emerald`, `White`), **Spacing**, **Corner Radius**, and **Title Footer**.
  - **In-Studio Gallery Picker**: Modal with scrollable **Load Album** list, **Folders** sidebar, **Saved Faces** horizontal filter row (5 visible faces + scroll to filter by person), and infinite-scroll photo grid.
  - **Social Ratios & Export**: 8 platform presets (`1:1` Square, `4:5` IG Portrait, `9:16` Story/WA Status, `3:4` IG Grid, `2:3` Pinterest, `16:9` YouTube, `3:2` DSLR, `1.91:1` Link Card), preview-only **9:16 Story / WA Safe-Zone Guide**, and `2400px` **PNG**, **JPEG**, or **WebP** export.

- **Slideshow Video Studio (`/slideshow`)**
  - **Interactive Slide Filmstrip**: Click any slide thumbnail to pause on that slide and **Edit** (pan, `1×–3×` zoom, Brightness, Contrast, Saturation), **Rotate 90°**, **Replace**, or **Reset**; drag thumbnails to reorder slides.
  - **Image Framing Modes**: Choose **Fill Frame** (`cover`), **Fit + Blur** (blurred photo backdrop), or **Fit Dark** globally or per slide so landscape/portrait photos fit `9:16` or `16:9` cleanly.
  - **Video Controls & Full HD Export**: **Ken Burns Zoom**, **Crossfade / Cut** transitions, slide duration (`2–6s`), captions, **9:16 Story / WA Safe-Zone Guide**, and local `MediaRecorder` WebM/MP4 export in **1080p Full HD** (`1080×1920` / `1920×1080`) or **720p Fast**.

---

### 4. Cleanup, Insights & Sources

- **Duplicate & Burst Cleaner (`/culling`)**
  - Cross-folder perceptual hash, embedding similarity, and timestamp burst grouping with **Re-scan All Photos**, `Date` / `File Size` sorting, auto-recommended keepers, and bulk Trash deletion.

- **Utilities & Local OCR (`/utilities`)**
  - **Local OCR (`macOS Vision`)**: Extracts searchable text from receipts, notes, and screenshots locally without cloud APIs (`GET /api/photos/{id}/ocr`).
  - **Smart Clutter Categories**: Detects **WhatsApp Images**, **Screenshots**, **Documents**, and **Blurry Photos** with background scanning and bulk cleanup.

- **Library Insights (`/insights`)**
  - Interactive analytics dashboard featuring a **GitHub-style Shooting Activity Heatmap** (year navigation + day hover counts), **Time-of-Day** & **Monthly Capture Trends**, **Exposure Histograms** (ISO, aperture, shutter speed, focal length), **Storage & Format Breakdown** (Internal vs. External + Top Folders by Size linking directly into filtered Gallery), and **Camera & Lens Gear Leaderboard**.

- **Google Photos Multi-Account Sync (`/google-photos`)**
  - **Google Picker API**: Connect multiple Google accounts via OAuth (`photospicker.mediaitems.readonly`), pick albums/photos, download originals with live progress + `mediaItem.id` deduplication, and auto-index faces in the background.
  - **Google Takeout Importer**: Import `.zip` archives or extracted folders per account, merge `.json` / `.supplemental-metadata.json` timestamps & GPS into EXIF, deduplicate via SHA-256, organize into `YYYY/MM`, and auto-index.

- **Photo Library & Rich Lightbox (`/library`)**
  - **Incremental Parallel Folder Sync**: Recursively scans nested folders with configurable concurrency, live SSE progress, cancellation, stale-photo pruning, folder renaming, and `Last Synced` timestamps.
  - **Rich Lightbox**: Smooth zoom & cursor-centered pan (`100%–400%`), clockwise **90° view rotation**, bottom-right face strip (saved people + quality-filtered unregistered faces), OCR text viewer, EXIF/GPS details, Download (auto-converts HEIC/DNG), **Open in Finder**, and **Move to Trash** (`send2trash`).

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | Next.js `16.5.0` (App Router, Turbopack), React `19`, TypeScript `5`, Tailwind CSS `4`, Framer Motion, Lucide React, Leaflet |
| **Backend** | Python `3.12`, FastAPI, Uvicorn, InsightFace (`antelopev2`), ONNX Runtime (`CoreMLExecutionProvider`), CLIP (`clip-vit-base-patch32`), Pillow + `pillow-heif`, NumPy, `send2trash` |
| **Database** | PostgreSQL (`psycopg` + `psycopg_pool`) with `TIMESTAMPTZ` dates, JSONB rules, and covering indexes |
| **Tooling** | `uv`, `pytest`, ESLint (`eslint-config-next`), Prettier, `knip` |

---

## Prerequisites (macOS & Windows)

- **Operating System**: **macOS** (Apple Silicon recommended for CoreML & Vision OCR) or **Windows 10/11** (64-bit)
- **PostgreSQL 14+** running locally on port `5432`
- **Python 3.12** (`>=3.12,<3.13`) and [`uv`](https://docs.astral.sh/uv/)
- **Node.js 22+ LTS** and `npm`

---

## Setup & Quick Start

### 1. Install Prerequisites

**macOS (Homebrew):**
```bash
brew install postgresql@16 python@3.12 node@22 uv
brew services start postgresql@16
```

**Windows (PowerShell via `winget`):**
```powershell
winget install PostgreSQL.PostgreSQL.16
winget install Python.Python.3.12
winget install OpenJS.NodeJS.LTS
winget install astral-sh.uv
# Optional (only needed if InsightFace C++ extensions compile from source):
# Install Visual Studio Build Tools with "Desktop development with C++"
```

### 2. Configure Environment Variables

**macOS:**
```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

**Windows (PowerShell):**
```powershell
Copy-Item backend\.env.example backend\.env
Copy-Item frontend\.env.example frontend\.env
```

Edit `backend/.env` with your PostgreSQL credentials:

```env
DATABASE_URL=postgresql://postgres:your_password@127.0.0.1:5432/postgres?schema=kwikpic
DB_SCHEMA=kwikpic
# Optional: Google Photos Picker API OAuth credentials (redirect URI: http://localhost:3002/google-photos)
# KWIKPIC_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
# KWIKPIC_GOOGLE_CLIENT_SECRET=your-client-secret
```

> **Note:** On first startup, the backend automatically creates the `kwikpic` schema, tables, and indexes, and downloads the InsightFace `antelopev2` model pack into `~/.insightface/models/` (macOS) or `C:\Users\<user>\.insightface\models\` (Windows).

### 3. Backend Setup (Python 3.12 + `uv`)

```bash
cd backend
uv python install 3.12   # ensures Python 3.12 is used
uv sync                  # installs FastAPI, InsightFace, ONNX Runtime, CLIP, etc.
```

> `pyobjc-framework-vision` and `pyobjc-framework-quartz` are automatically scoped to `sys_platform == 'darwin'`, so `uv sync` installs cleanly on both macOS and Windows.

### 4. Frontend Setup (Node.js 22+ + `npm`)

```bash
cd frontend
npm install
```

### 5. Run Development Servers

**macOS (`./dev.sh`):**
```bash
chmod +x dev.sh
./dev.sh
```

**Windows PowerShell (`./dev.ps1`):**
```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\dev.ps1
```

Or run them in two separate terminals (works on both macOS and Windows):

```bash
# Terminal 1 — Backend (http://127.0.0.1:8000)
cd backend && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# Terminal 2 — Frontend (http://localhost:3002)
cd frontend && npm run dev -- --port 3002
```

Open [http://localhost:3002](http://localhost:3002) in your browser.

### Platform Notes (Windows vs. macOS)
- **Reveal in Explorer / Finder**: Opens **Finder** on macOS (`open -R`) and **File Explorer** on Windows (`explorer /select,...`).
- **Trash / Recycle Bin**: Uses `send2trash` on both macOS Trash and Windows Recycle Bin.
- **Local OCR (`/utilities`)**: Uses Apple `Vision` on macOS and `RapidOCR` (ONNX Runtime) on Windows/Linux — zero external Tesseract install required.
- **`.dng` RAW files**: Uses macOS `sips` on macOS; standard formats (`.jpg`, `.png`, `.webp`, `.heic`, `.heif`) work identically on both OSes.

---

## Project Structure

```text
kwikpic/
├── dev.sh                        # macOS/Linux dev launcher (backend + frontend)
├── dev.ps1                       # Windows PowerShell dev launcher (backend + frontend)
├── backend/
│   ├── .env.example              # Backend environment template
│   ├── pyproject.toml            # Python dependencies & pytest config
│   ├── app/
│   │   ├── config.py             # Pydantic settings (models, thresholds, concurrency)
│   │   ├── db.py                 # PostgreSQL pool, schema, queries, RAM face cache
│   │   ├── main.py               # FastAPI routes
│   │   └── services/
│   │       ├── best_shots.py     # Aesthetic, sharpness & face-quality scoring
│   │       ├── clip_backfill.py  # Background CLIP embedding indexer
│   │       ├── clip_engine.py    # Local ONNX CLIP text/image encoder
│   │       ├── culling.py        # Cross-folder duplicate & burst grouping
│   │       ├── explore.py        # Zero-shot CLIP scene & category scoring
│   │       ├── face_clustering.py# Unassigned face clustering & suggestions
│   │       ├── face_engine.py    # InsightFace + CoreML + 2x2 tiled detection + NMS
│   │       ├── google_picker.py  # Multi-account Google OAuth + Photos Picker API
│   │       ├── image_loader.py   # EXIF/GPS extraction, HEIC/DNG support, thumbnails
│   │       ├── indexer.py        # Parallel folder scanner + SSE + precompute
│   │       ├── memories.py       # Daily rotating Memories generator
│   │       ├── query_parser.py   # Natural-language semantic search query parser
│   │       ├── takeout_importer.py # Google Takeout importer + EXIF merge + dedup
│   │       ├── utilities.py      # macOS Vision OCR, blur, WhatsApp & screenshot detection
│   │       └── utilities_backfill.py # Background utilities & OCR scanner
│   └── tests/                    # Pytest suite (temp Postgres schemas)
└── frontend/
    ├── .env.example              # Frontend port config
    ├── .prettierrc               # Prettier formatting config
    ├── eslint.config.mjs         # ESLint config (next/core-web-vitals + typescript)
    ├── next.config.ts            # Proxies /api/* to FastAPI backend (100MB limit)
    └── src/
        ├── app/                  # Routes: /, /photos, /favorites, /explore, /best-shots,
        │                         # /albums, /collage, /slideshow, /studio, /memories,
        │                         # /people, /places, /culling, /utilities, /insights,
        │                         # /google-photos, /library
        ├── components/           # Feature UI, studio editors, lightboxes, skeletons
        ├── lib/                  # API client, 1-hour global cached SSR/client services
        └── types/                # Centralized TypeScript interfaces (src/types/*)
```

---

## API Overview

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Health check & active model/provider info |
| `GET` | `/api/stats` | Library counts, synced folders, and active scan state |
| `POST` / `GET` | `/api/index` · `/cancel` · `/events` | Incremental/forced folder indexing, cancellation & SSE progress |
| `GET` | `/api/photos` | Paginated synced photos (`limit`, `offset`, `order`, `sort`, `folder_id`, `favorites_only`, `storage_type`) |
| `GET` | `/api/search/semantic` | Local CLIP semantic search + structured query parsing |
| `POST` | `/api/search` | Hybrid face search (`file` or `face_id`, `threshold`, `face_indices`) |
| `GET` / `POST` | `/api/people` · `/group` · `/clusters` | Saved people, couple/group creation, and unknown face clustering |
| `GET` / `PATCH` / `DELETE` | `/api/people/{id}` | Paginated person timeline, rename/pin/threshold, delete, `/references`, `/recompute`, `/avatar` |
| `GET` | `/api/explore/summary` · `/{slug}` | CLIP scene & subject categories and filtered photo feeds |
| `GET` | `/api/best-shots` | Ranked best photos by aesthetic & facial quality score |
| `GET` / `POST` | `/api/memories` · `/{id}/seen` · `/{id}/save` · `/{id}/dismiss` | Daily rotating Memories feed and interaction state |
| `GET` / `POST` / `PATCH` / `DELETE` | `/api/albums` · `/preview-rules` · `/{id}/download` | Manual & Smart Rule-Based Albums + ZIP export |
| `GET` | `/api/studio/photos` | Load selected photo IDs or album photos into Collage / Slideshow Studio |
| `GET` | `/api/places/points` · `/photos` | GPS map clusters and area photo feeds |
| `GET` / `POST` | `/api/culling/groups` · `/rescan` | Duplicate & burst photo groups and full library rescan |
| `GET` / `POST` | `/api/utilities/summary` · `/photos` · `/scan` · `/api/photos/{id}/ocr` | OCR, WhatsApp, screenshot, document, and blurry photo tools |
| `GET` | `/api/insights` | Shooting heatmap, time/month trends, exposure histograms, storage & gear stats |
| `GET` / `POST` / `DELETE` | `/api/google/*` · `/api/google-takeout/*` | Multi-account Google Photos Picker & Takeout import |
| `GET` / `POST` | `/api/thumbnails/{id}` · `/api/images/{id}` · `/reveal` · `/bulk-delete` | Media serving, macOS Finder reveal, and Trash deletion |

---

## Testing, Linting & Production Build

### Backend Tests

Requires PostgreSQL running locally (tests create and drop temporary `kwikpic_test_*` schemas automatically):

```bash
cd backend
uv run pytest -v
```

### Frontend Format, Lint, Dead-Code Check, Typecheck & Build

```bash
cd frontend
npm run format
npm run lint
npx tsc --noEmit
bun x knip
npm run build
```

To run the production Next.js server after building:

```bash
cd frontend
npm run start -- --port 3002
```
