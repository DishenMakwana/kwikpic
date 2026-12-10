# Backend Domain (`backend/`)

## Modules
- `app/config.py`: `Settings` (`KWIKPIC_*` env prefix):
  - DB: `database_url`, `db_schema="kwikpic"`
  - Face Engine: `model_name="antelopev2"`, `det_size=(1600,1600)`, `det_thresh=0.35`, `tiled_detection=True`
  - Search/Precompute: `default_threshold=0.55`, `precompute_min_threshold=0.25`
  - Lightbox Face Strip Quality: `face_strip_min_det_score=0.72`, `face_strip_min_size_px=64`, `face_strip_min_blur_score=4.0`, `face_strip_max_yaw_ratio=0.40`, `face_strip_min_eye_span_ratio=0.24`
  - Storage & Google: `thumbnail_max_size=480`, `preview_max_size=2048`, `preview_webp_quality=85`, `sync_concurrency=5`, `google_client_id`, `google_client_secret`, `google_photos_dir=/Users/dishen/Documents/personal/Photos`
- `app/db.py`: `Database` (`psycopg_pool`), schema auto-migration, RAM face matrix cache (`load_all_face_records()`), SQL-paginated `get_person_timeline_page`, `get_person_folder_counts` (excludes 0-match folders), `get_photo_faces_with_people`, `update_face_quality`.
- `app/main.py`: `create_app()` FastAPI routes, startup model warmup, `POST /api/search` & `POST /api/people` supporting both `file` upload and direct `face_id` DB embedding lookup, `GET /api/faces/{id}/crop` (`max-age=3600`), `GET /api/people/{id}/avatar` (`must-revalidate`), offline `/Volumes/...` preview fallback.
- `app/services/face_engine.py`: `FaceEngine` (`CoreMLExecutionProvider` -> `CPUExecutionProvider`, 2×2 tiled detection + IoU NMS), `compute_pose_metrics` (5-pt `kps` yaw/eye-span), `compute_face_blur_score` (scale-normalized `160×160` Laplacian variance), `detect_pose_map` (single-pass full-image landmark recovery for legacy faces).
- `app/services/image_loader.py`: EXIF/GPS parsing, HEIC/DNG (`sips`), `480px` thumbnails, `2048px` WebP smart previews, `save_face_avatar`, `save_group_avatar` (`2×1`, `2×2`, `3×2` for 5–6, `3×3` for 7–9 members).
- `app/services/indexer.py`: `FolderIndexer` with `ScanProgress.source` (`"local" | "google_photos"`) and SSE `_emit()`.
- `app/services/google_picker.py`: Multi-account OAuth (`photospicker.mediaitems.readonly` + `userinfo.email`), `backend/data/google_accounts/` token & `_synced.json` persistence, background `ThreadPoolExecutor(6)` downloads, `PickerSyncStatus`.
- `app/services/takeout_importer.py`: `.zip`/folder extraction, `.json`/`.supplemental-metadata.json` EXIF/GPS merge, SHA-256 deduplication, `YYYY/MM/` organization, auto-indexing.
