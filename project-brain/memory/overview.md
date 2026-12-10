# KwikPic Overview

KwikPic is a privacy-first, local AI face search and photo organization studio for macOS (Apple Silicon CoreML).

## Core Capabilities
- Local folder indexing (`.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`, `.heif`, `.dng`) with 512-D InsightFace (`antelopev2`) embeddings.
- Sub-10ms vectorized NumPy + precomputed PostgreSQL face search (single, multi-face, and saved people/groups).
- Google Photos multi-account sync via **Google Photos Picker API** and **Google Takeout Importer**.
- Justified timeline views (Gallery, Favorites, People & Faces, Face Search) with Apple-style lightbox face strip.

## Runtime Ports
- Backend (FastAPI / Uvicorn): `http://127.0.0.1:8000`
- Frontend (Next.js 16.5.0): `http://localhost:3002` (proxies `/api/*` to `:8000`)
- Launch script: `./dev.sh` (frees ports `8000`/`3002`, clears `__pycache__` & `.next`, starts both).
