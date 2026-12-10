# Implementation Plan: Local CLIP Semantic Search (Option 1)

## Goal Description
Add **100% local natural-language photo search** to KwikPic using **CLIP (`clip-vit-base-patch32`) on ONNX Runtime (`CoreMLExecutionProvider`)** and an in-memory L2-normalized NumPy matrix backed by PostgreSQL (`kwikpic.photo_embeddings`).

## Search Field Placement
- **Primary:** Integrated Semantic Search bar in **Gallery (`/photos`)** header (`SyncedPhotosView.tsx`) with `⌘K` shortcut, combinable with `All Folders` and `Internal / External` filters.
- **Indexing / Backfill:** **Semantic Search Index (CLIP)** card in **Photo Library (`/library`)** (`FolderScanner.tsx`) for background embedding generation of existing photos, plus automatic embedding during `FolderIndexer` runs.

## Architecture
1. `backend/app/services/clip_engine.py`: ONNX Runtime (`CoreMLExecutionProvider` → `CPUExecutionProvider`) wrapper for `Xenova/clip-vit-base-patch32` (`vision_model.onnx`, `text_model.onnx`, `tokenizer.json`) cached under `backend/data/models/clip-vit-base-patch32/`.
2. `backend/app/db.py`: `kwikpic.photo_embeddings` table (`photo_id PK`, `model_name`, `embedding BYTEA`, `created_at`) + RAM-cached normalized matrix (`load_all_photo_embeddings()`).
3. `backend/app/services/clip_backfill.py` & `indexer.py`: Auto-embed newly indexed photos and backfill existing library from `thumbs/{photo_id}.jpg` / `previews/{photo_id}.webp` / original path.
4. `backend/app/main.py`: `GET /api/search/semantic`, `GET /api/search/semantic/status`, `POST /api/search/semantic/backfill`, `POST /api/search/semantic/cancel`.
5. `frontend/src/`: Centralized types in `src/types/face-search.ts`, API helpers in `src/lib/api.ts`, search bar in `SyncedPhotosView.tsx`, and backfill card in `FolderScanner.tsx`.
