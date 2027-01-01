# KwikPic Overview

KwikPic is a privacy-first, local AI photo and face search studio built for **macOS** (Apple Silicon CoreML + Apple Vision OCR) and **Windows 10/11** (CPU/ONNX + RapidOCR).

## Core Capabilities
- **Local Folder Indexing & Previews:** Recursive indexing (`.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`, `.heif`, `.dng`) with 512-D InsightFace (`antelopev2`) face embeddings, `480px` JPEG thumbnails, `2048px` WebP smart previews, and SSE live progress.
- **Face Search & People Clustering:** Sub-10ms vectorized NumPy + precomputed PostgreSQL face search (single, multi-face, saved people/groups, `only=1|true` exclusive solo/group filter, and unassigned face clustering).
- **Hybrid Semantic & OCR Search:** Local ONNX CLIP (`Xenova/clip-vit-base-patch32`) with 2-template prompt ensemble, mean-centering (`alpha=0.25`), adaptive z-score cutoff, and Reciprocal Rank Fusion (`k=60`) with PostgreSQL `photo_ocr` FTS, filename, and folder matches.
- **AI Discovery & Analytics:** Explore (12 curated CLIP categories), Best Shots quality/aesthetic ranking, Daily Rotating Memories, Places GPS Map (MapLibre GL), Duplicate & Burst Cleaner, Utilities & Local OCR, and Library Insights.
- **Collections & Creative Studios:** Manual & Smart Rule-Based Albums, Interactive Collage Studio (`2400px` PNG/JPEG/WebP), and Slideshow Video Studio (`MediaRecorder` WebM/MP4 in 720p/1080p).
- **Google Photos Sync:** Multi-account Google Photos Picker API OAuth sync and Google Takeout `.zip`/folder importer.

## Scale Snapshot (2026-12-29)
- **22** Next.js App Router pages (with paired `loading.tsx` skeletons)
- **75** FastAPI endpoints (`backend/app/main.py`)
- **16** backend service modules (`backend/app/services/`)
- **13** PostgreSQL tables (`mvs: []` — no Materialized Views)
- **70** pytest backend tests across 17 test files

## Runtime Ports & Launchers
- **Backend (FastAPI / Uvicorn):** `http://127.0.0.1:8000`
- **Frontend (Next.js 16.5.0):** `http://localhost:3002` (proxies `/api/*` to `:8000`)
- **Launchers:** `./dev.sh` (macOS/Linux) and `.\dev.ps1` (Windows PowerShell).
