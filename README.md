# KwikPic — AI Face Search

KwikPic is a privacy-first, local face search and photo organization studio built for macOS (Apple Silicon CoreML) with **Next.js 16**, **FastAPI**, **InsightFace (`antelopev2`)**, and **PostgreSQL**.

Index your local photo folders (`.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`, `.heif`, `.dng`), search across tens of thousands of faces in milliseconds, save people & couple/group timelines, browse your entire synced gallery, and inspect full EXIF/GPS metadata—without uploading a single photo to the cloud.

---

## Features

- **High-Recall Face Detection & Recognition (`antelopev2`)**
  - Uses InsightFace `antelopev2` (`SCRFD-10GF` + `glintr100` ResNet-100 512-D embeddings) accelerated by ONNX Runtime `CoreMLExecutionProvider` with CPU fallback.
  - High-resolution (`1600×1600`) + **2×2 overlapping tiled detection** (`15%` overlap + IoU NMS deduplication) for photos `>= 2000px` so even small or distant faces in wide group shots are captured accurately.
- **Sub-10ms Vectorized & Precomputed Search**
  - In-memory L2-normalized NumPy matrix (`matrix @ q`) for instant live search across all indexed faces.
  - Precomputed `person_photo_matches` summary table in PostgreSQL for saved people and hybrid multi-face search (combining precomputed SQL hits for saved people with live NumPy matching for unsaved faces).
  - Supports multi-face intersection (`All Faces`) and multi-occurrence collage detection.
- **Google Photos-Style Views**
  - **Gallery** (`/photos`): Browse all synced database photos in a Google Photos-style justified timeline grouped by date, defaulting to newest-first (`desc`) with `Newest ↓ / Oldest ↑` sorting, a searchable custom folder filter dropdown, and infinite scroll pagination.
  - **Timeline** (default search view): Date-grouped edge-to-edge justified rows (`ResizeObserver` + `requestAnimationFrame` with smooth tile transitions) with year-aware headings, hover match percentages in the top-right corner, face bounding-box overlays, and `Date` / `Similarity` sorting synced to URL params.
  - **Masonry** & **Grid** layouts with `Face Boxes` visibility toggle.
  - **People & Faces** (`/people` and `/people/[id]`): Saved face-avatar grid, pin-to-top (`is_pinned`), inline rename, styled delete confirmation, **Couple / Group** creation (with `2×1`, `2×2`, `3×2`, and `3×3` grid avatars up to 9 members), SQL-paginated timelines (`100`/page + infinite scroll), searchable **All Folders** dropdown (showing only folders with matching photos), per-person saved similarity threshold (default `0.55` Strict), **Add Reference** (multi-photo embedding averaging), **Re-run Matching**, **Face Boxes** toggle, and `ASC`/`DESC` date sorting.
- **Google Photos Multi-Account Sync** (`/google-photos`)
  - **Google Picker API** (default): Connect multiple Google accounts via OAuth (`photospicker.mediaitems.readonly`), pick albums/photos, download originals in parallel with live progress + `mediaItem.id` deduplication, and auto-index faces in the background (isolated from Sync Local Folder).
  - **Google Takeout Importer**: Import `.zip` archives or extracted Takeout folders per account, merge `.json` / `.supplemental-metadata.json` timestamps & GPS into EXIF, deduplicate album copies via SHA-256, organize into `YYYY/MM`, and auto-index.
- **Browser Camera Capture, Upload & RAW/HEIC Conversion**
  - Upload a portrait (drag-and-drop or browse) or capture directly from your browser camera (`getUserMedia` with mirror toggle and multi-camera switching).
  - Automatically converts `.dng` (via macOS `sips`) and `.heic`/`.heif` uploads into browser-viewable JPEGs (`POST /api/preview`) and downscales oversized uploads (`> 4 MB`) client-side before searching.
- **Rich Lightbox, Apple-Style Face Strip & macOS Integration**
  - Bottom-right horizontal face strip showing saved people first (clicking opens `/people/{id}`) and high-quality unregistered faces (`det_score >= 0.72`, `size >= 64px`, blur & frontal pose checks with lazy Postgres caching; clicking opens `/?face_id=...` to search & save using the stored 512-D embedding).
  - Smooth zoom & cursor-centered pan (`100%–400%`), keyboard navigation, EXIF camera/lens/exposure details, clickable GPS coordinates (Google Maps), Copy Path, Download (auto-converts HEIC/DNG to JPEG), and **Open in Finder**.
- **Incremental Parallel Folder Sync**
  - Recursively scans all nested subfolders, supports configurable concurrency, live Server-Sent Events (SSE) progress bar, cancellation support, automatic stale-photo pruning, auto-extracted folder display names, and `Last Synced` timestamps.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | Next.js `16.5.0` (App Router, Turbopack), React `19`, TypeScript `5`, Tailwind CSS `4`, Framer Motion, Lucide React |
| **Backend** | Python `3.12`, FastAPI, Uvicorn, InsightFace (`antelopev2`), ONNX Runtime (`CoreMLExecutionProvider`), Pillow + `pillow-heif`, NumPy |
| **Database** | PostgreSQL (`psycopg` + `psycopg_pool`) with `TIMESTAMPTZ` dates and covering indexes |
| **Tooling** | `uv`, `pytest`, ESLint (`eslint-config-next`), Prettier |

---

## Prerequisites

- **macOS** (Apple Silicon recommended for CoreML acceleration; works on CPU fallback too)
- **PostgreSQL 14+** running locally
- **Python 3.12** and [`uv`](https://docs.astral.sh/uv/)
- **Node.js 22+** and `npm`

---

## Setup & Quick Start

### 1. Configure Environment Variables

Copy the example env files and set your PostgreSQL connection string:

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env
```

Edit `backend/.env` with your PostgreSQL credentials:

```env
DATABASE_URL=postgresql://postgres:your_password@127.0.0.1:5432/postgres?schema=kwikpic
DB_SCHEMA=kwikpic
# Optional: Google Photos Picker API OAuth credentials (redirect URI: http://localhost:3002/google-photos)
# KWIKPIC_GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
# KWIKPIC_GOOGLE_CLIENT_SECRET=your-client-secret
```

> **Note:** On first startup, the backend automatically creates the `kwikpic` schema, tables (`synced_folders`, `photos`, `faces`, `people`, `person_references`, `person_photo_matches`, `person_members`), and indexes, and downloads the InsightFace `antelopev2` model pack into `~/.insightface/models/`.

### 2. Install Dependencies

```bash
# Backend
cd backend
uv sync

# Frontend
cd ../frontend
npm install
```

### 3. Run Development Servers

Run both FastAPI (`http://127.0.0.1:8000`) and Next.js (`http://localhost:3002`) together:

```bash
chmod +x dev.sh
./dev.sh
```

Or run them separately:

```bash
# Terminal 1 — Backend
cd backend && uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload

# Terminal 2 — Frontend
cd frontend && npm run dev -- --port 3002
```

Open [http://localhost:3002](http://localhost:3002) in your browser.

---

## Project Structure

```text
kwikpic/
├── dev.sh                        # Starts backend + frontend dev servers together
├── backend/
│   ├── .env.example              # Backend environment template
│   ├── pyproject.toml            # Python dependencies & pytest config
│   ├── app/
│   │   ├── config.py             # Pydantic settings (model, thresholds, concurrency)
│   │   ├── db.py                 # PostgreSQL pool, schema, queries, RAM face cache
│   │   ├── main.py               # FastAPI routes (index, search, people, media)
│   │   └── services/
│   │       ├── face_engine.py    # InsightFace + CoreML + 2x2 tiled detection + NMS + pose/blur checks
│   │       ├── google_picker.py  # Multi-account Google OAuth + Photos Picker API sync
│   │       ├── image_loader.py   # EXIF/GPS extraction, HEIC/DNG (sips) support, thumbnails, avatars
│   │       ├── indexer.py        # Parallel folder scanner + SSE + incremental precompute
│   │       └── takeout_importer.py # Google Takeout zip/folder importer + JSON EXIF merge + SHA-256 dedup
│   └── tests/
│       └── test_api.py           # Pytest suite (temp Postgres schemas + mock engines)
└── frontend/
    ├── .env.example              # Frontend port config
    ├── .prettierrc               # Prettier formatting config
    ├── eslint.config.mjs         # ESLint config (next/core-web-vitals + typescript)
    ├── next.config.ts            # Proxies /api/* to FastAPI backend (100MB limit)
    └── src/
        ├── app/                  # Routes: /, /photos, /favorites, /google-photos, /library, /people, /people/[id]
        ├── components/           # UI components (ReferenceUploader, PhotoTimelineView, GooglePhotosSyncCard, etc.)
        ├── lib/                  # API client, cached SSR services & face bounding-box color palette
        └── types/                # Centralized TypeScript interfaces (components.ts, face-search.ts, cache.ts)
```

---

## API Overview

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Health check & active model/provider info |
| `GET` | `/api/stats` | Library counts, synced folders, and active scan state |
| `POST` | `/api/index` | Start incremental or forced folder indexing (`concurrency`, `force`) |
| `POST` | `/api/index/cancel` | Cancel an active scan |
| `GET` | `/api/index/events` | SSE stream of live indexing progress |
| `GET` | `/api/photos` | Paginated list of all synced photos (`limit`, `offset`, `order`, `folder_id`) |
| `POST` | `/api/preview` | Convert `.dng` / `.heic` / `.heif` upload into a browser-compatible JPEG |
| `POST` | `/api/search` | Hybrid face search (`file` or `face_id`, `threshold`, `face_indices`) |
| `GET` / `POST` | `/api/people` | List saved people or save a new person (`file` or `face_id`, `threshold`) |
| `POST` | `/api/people/group` | Create a couple/group item from 2+ saved people |
| `GET` / `PATCH` / `DELETE` | `/api/people/{id}` | Get paginated precomputed timeline (`threshold`, `order`, `limit`, `offset`, `folder_id`), rename/pin/update threshold, or delete |
| `POST` | `/api/people/{id}/references` | Add an extra reference photo, average embeddings, and recompute matches |
| `POST` | `/api/people/{id}/recompute` | Save threshold and re-run matching across all indexed faces |
| `GET` | `/api/people/{id}/avatar` | Serve cropped JPEG / grid avatar (`must-revalidate`) |
| `GET` | `/api/photos/{id}/faces` | Get quality-filtered faces + matched person names for a photo |
| `GET` | `/api/faces/{id}/crop` | Serve (or lazily generate) `320px` face crop JPEG (`1h` cache) |
| `POST` / `GET` | `/api/google-takeout/import` · `/status` | Import Google Takeout zip/folder with JSON EXIF merge & live status |
| `GET` / `POST` / `DELETE` | `/api/google/*` | Multi-account Google OAuth & Photos Picker API session/sync |
| `PATCH` / `DELETE` | `/api/folders/{id}` | Rename display label or delete synced folder records from DB |
| `GET` | `/api/thumbnails/{id}` | Serve (or lazily generate) `480px` JPEG thumbnail |
| `GET` | `/api/images/{id}` | Serve full-resolution image (HEIC/DNG converted to JPEG) |
| `POST` | `/api/photos/{id}/reveal` | Reveal original file in macOS Finder |

---

## Testing, Linting & Production Build

### Backend Tests

Requires PostgreSQL running locally (tests create and drop temporary `kwikpic_test_*` schemas automatically):

```bash
cd backend
uv run pytest -v
```

### Frontend Format, Lint, Typecheck & Build

```bash
cd frontend
npm run format
npm run lint
npx tsc --noEmit
npm run build
```

To run the production Next.js server after building:

```bash
cd frontend
npm run start -- --port 3002
```
