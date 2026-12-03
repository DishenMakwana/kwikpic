# KwikPic — AI Face Search

KwikPic is a privacy-first, local face search and photo organization studio built for macOS (Apple Silicon CoreML) with **Next.js 16**, **FastAPI**, **InsightFace (`antelopev2`)**, and **PostgreSQL**.

Index your local photo folders (`.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`, `.heif`), search across tens of thousands of faces in milliseconds, save people & couple/group timelines, and inspect full EXIF/GPS metadata—without uploading a single photo to the cloud.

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
  - **Timeline** (default): Date-grouped edge-to-edge justified rows (`ResizeObserver`) with year-aware headings, face bounding-box overlays, and `Date` / `Similarity` sorting synced to URL params.
  - **Masonry** & **Grid** layouts with `Face Boxes` visibility toggle.
  - **People & Faces** (`/people` and `/people/[id]`): Saved face-avatar grid, pin-to-top (`is_pinned`), inline rename, styled delete confirmation, **Couple / Group** creation (e.g., photos containing both Person A and Person B together), **Re-run Matching**, and `ASC`/`DESC` date sorting.
- **Browser Camera Capture & Upload**
  - Upload a portrait (drag-and-drop or browse) or capture directly from your browser camera (`getUserMedia` with mirror toggle and multi-camera switching).
- **Rich Lightbox & macOS Integration**
  - Smooth zoom & cursor-centered pan (`100%–400%`), keyboard navigation, EXIF camera/lens/exposure details, clickable GPS coordinates (Google Maps), Copy Path, Download (auto-converts HEIC to JPEG), and **Open in Finder**.
- **Incremental Parallel Folder Sync**
  - Configurable concurrency, live Server-Sent Events (SSE) progress bar, cancellation support, automatic stale-photo pruning, and `Last Synced` timestamps.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | Next.js `16.4.6` (App Router, Webpack), React `19`, TypeScript `5`, Tailwind CSS `4`, Framer Motion, Lucide React |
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
```

> **Note:** On first startup, the backend automatically creates the `kwikpic` schema, tables (`synced_folders`, `photos`, `faces`, `people`, `person_photo_matches`, `person_members`), and indexes, and downloads the InsightFace `antelopev2` model pack into `~/.insightface/models/`.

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
│   │       ├── face_engine.py    # InsightFace + CoreML + 2x2 tiled detection + NMS
│   │       ├── image_loader.py   # EXIF/GPS extraction, HEIC support, thumbnails, avatars
│   │       └── indexer.py        # Parallel folder scanner + SSE + incremental precompute
│   └── tests/
│       └── test_api.py           # Pytest suite (temp Postgres schemas + mock engines)
└── frontend/
    ├── .env.example              # Frontend port config
    ├── .prettierrc               # Prettier formatting config
    ├── eslint.config.mjs         # ESLint config (next/core-web-vitals + typescript)
    ├── next.config.ts            # Proxies /api/* to FastAPI backend
    └── src/
        ├── app/                  # Routes: /, /library, /people, /people/[id]
        ├── components/           # UI components (ReferenceUploader, PhotoTimelineView, etc.)
        ├── lib/                  # API client & face bounding-box color palette
        └── types/                # Centralized TypeScript interfaces (components.ts, face-search.ts)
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
| `POST` | `/api/search` | Hybrid face search (`file`, `threshold`, `face_indices`) |
| `GET` / `POST` | `/api/people` | List saved people or save a new person from an uploaded portrait |
| `POST` | `/api/people/group` | Create a couple/group item from 2+ saved people |
| `GET` / `PATCH` / `DELETE` | `/api/people/{id}` | Get precomputed timeline (`threshold`, `order`), rename/pin, or delete |
| `POST` | `/api/people/{id}/recompute` | Re-run matching across all indexed faces & persist in DB |
| `GET` | `/api/people/{id}/avatar` | Serve cropped JPEG avatar |
| `PATCH` / `DELETE` | `/api/folders/{id}` | Rename display label or delete synced folder records from DB |
| `GET` | `/api/thumbnails/{id}` | Serve (or lazily generate) `480px` JPEG thumbnail |
| `GET` | `/api/images/{id}` | Serve full-resolution image (HEIC converted to JPEG) |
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
