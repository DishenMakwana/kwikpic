# Backend Domain (`backend/`)

## Core Entry Modules
- `app/config.py` (`Settings`, `KWIKPIC_*` env prefix, `.env` loaded from `backend/.env`):
  - Server & DB: `host="127.0.0.1"`, `port=8000`, `database_url`, `db_schema="kwikpic"`
  - Face Engine: `model_name="antelopev2"`, `det_size=(1600, 1600)`, `det_thresh=0.35`, `tiled_detection=True`, `default_threshold=0.55`, `precompute_min_threshold=0.25`
  - Lightbox Face Strip Quality: `face_strip_min_det_score=0.72`, `face_strip_min_size_px=64`, `face_strip_min_blur_score=4.0`, `face_strip_max_yaw_ratio=0.40`, `face_strip_min_eye_span_ratio=0.24`
  - Media & Sync: `thumbnail_max_size=480`, `preview_max_size=2048`, `preview_webp_quality=85`, `sync_concurrency=5`
  - CLIP: `clip_model_id="Xenova/clip-vit-base-patch32"`, `clip_default_threshold=0.18`
  - Google Photos: `google_client_id`, `google_client_secret`, `google_photos_dir=~/Documents/personal/Photos`
  - Formats: `.jpg`, `.jpeg`, `.png`, `.webp`, `.heic`, `.heif`, `.dng`
- `app/db.py` (`Database`, `psycopg_pool`): Schema creation/migration across 13 tables, `is_locked = FALSE` guard across queries, RAM face & CLIP embedding matrices, SQL pagination, smart album rule evaluation, OCR FTS search, insights aggregation, `get_photos_for_export`, and memories/culling/places/utilities persistence.
- `app/main.py` (`create_app()`): 77 FastAPI routes, startup warmup, `send2trash` bulk delete (skipping offline external files), temp ZIP & export streaming (`BackgroundTasks` cleanup, `expose_headers: X-KwikPic-Export-Summary`), SSE scan stream, in-memory TTL caches (`best_shots_cache` 300s, `utilities_summary_cache` 60s, `memories_cache`, stats cache).

## Services (`backend/app/services/`, 17 modules)
1. **`best_shots.py`** — CLIP aesthetic contrast (`POSITIVE_AESTHETIC_PROMPTS` vs `NEGATIVE_AESTHETIC_PROMPTS`, p5–p95 normalized) + face quality, blur, resolution, and favorite bonuses (`compute_best_shots`, `get_aesthetic_vectors`).
2. **`clip_backfill.py`** — `ClipBackfillService` + `ClipBackfillProgress` background embedding generator with cancel support.
3. **`clip_engine.py`** — `ClipEngine` local ONNX `Xenova/clip-vit-base-patch32` image & text encoder (`tokenizers` + `huggingface-hub`).
4. **`culling.py`** — `find_culling_groups`, `score_photo_quality`, `_file_sha256`, `_UnionFind` for cross-folder duplicate & burst grouping.
5. **`explore.py`** — `EXPLORE_CATEGORIES` (12 exact slugs: `weddings`, `portraits`, `nature`, `architecture`, `night`, `food`, `flowers`, `beach-water`, `vehicles`, `pets`, `festivals`, `travel`), `compute_explore_summary`, `score_explore_category`, cached prompt matrix.
6. **`face_clustering.py`** — `cluster_unknown_faces` cosine clustering for unnamed recurring faces (`Suggested People`).
7. **`face_engine.py`** — `FaceEngine` (`CoreMLExecutionProvider` -> `CPUExecutionProvider`), 2×2 tiled detection + IoU NMS, `compute_pose_metrics`, `compute_face_blur_score`, `DetectedFace`.
8. **`google_picker.py`** — `GooglePickerService` + `PickerSyncStatus`, multi-account OAuth (`photospicker.mediaitems.readonly` + `userinfo.email`), `backend/data/google_accounts/` persistence, `ThreadPoolExecutor(6)` downloads.
9. **`image_loader.py`** — EXIF/GPS parsing, HEIC/DNG (`sips` on `darwin`), `480px` thumbnails, `2048px` WebP previews, single & grid group avatars (`2×1`, `2×2`, `3×2`, `3×3`).
10. **`indexer.py`** — `FolderIndexer` + `ScanProgress` (`source: "local" | "google_photos"`), parallel indexing, stale pruning, SSE event broadcasting.
11. **`memories.py`** — `build_memories_collections`, `pick_diverse_hero_shots`, daily rotation sorting (`_daily_sort_key`).
12. **`photo_export.py`** — `ExportOptions`, `FilenameAllocator`, `resolve_export_config`, `build_sanitized_exif_bytes`, `encode_export_image`, `build_export_preview`, `execute_photo_export` (presets `original`/`high`/`balanced`/`small`/`custom`, default `metadata_mode="preserve"`, Orientation normalized to `1`, MakerNotes/thumbnails stripped, opt-in 2048px offline preview, 500 photos / 2 GiB bounds).
13. **`query_parser.py`** — `ParsedSearchQuery`, `parse_search_query` (people, folders, favorites, dates/months, time-of-day, camera, utility intent, contrastive color pairs).
14. **`semantic_ranker.py`** — `encode_prompt_ensemble` (2-template `0.45`/`0.55`, LRU 128), `compute_centered_scores` (`alpha=0.25`), `compute_adaptive_cutoff` (`z=2.2`, top-gap `0.045`), `fuse_hybrid_scores` (RRF `k=60`, semantic `1.0 + 0.015*score`, text `1.35` + fts/ocr `+0.004`, filename `+0.003`, folder `+0.0015`, clutter `-0.0045`, blur `-0.0030` `<50.0`, favorite `+0.0018`).
15. **`takeout_importer.py`** — `TakeoutImporter` + `TakeoutImportStatus`, `.zip`/folder extraction, `.json`/`.supplemental-metadata.json` EXIF/GPS merge, SHA-256 dedup, `YYYY/MM/` layout.
16. **`utilities.py`** — `is_whatsapp_candidate`, `is_screenshot_candidate`, `compute_image_blur_score` (3×3 patch-aware Laplacian variance on 480px, `BLUR_THRESHOLD = 75.0`), OS-guarded `extract_text_macos_vision` (`darwin`) / `extract_text_rapidocr` (non-`darwin`), `classify_photo_utility`.
17. **`utilities_backfill.py`** — `UtilitiesBackfillService` background clutter classification + OCR extraction with cancel support.

## Test Suite (`backend/tests/`, 79 tests)
`test_api.py` (28), `test_photo_export.py` (9), `test_semantic_relevance.py` (7), `test_semantic_search.py` (4), `test_culling.py` (3), `test_face_clustering.py` (3), `test_memories.py` (3), `test_utilities.py` (3), `test_albums_and_locked.py` (2), `test_best_shots.py` (2), `test_explore.py` (2), `test_insights.py` (2), `test_person_exclusive.py` (2), `test_places.py` (2), `test_size_sorting.py` (2), `test_smart_albums.py` (2), `test_studio.py` (2), `test_memories_rotation.py` (1).
