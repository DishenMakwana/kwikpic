# Database Schema (`kwikpic` PostgreSQL)

PostgreSQL 14+ schema managed by `backend/app/db.py` with auto-migrations on startup.

> **No Materialized Views (`mvs: []`):** KwikPic does **not** use PostgreSQL Materialized Views. Fast reads rely on targeted partial/composite/GIN indexes, the precomputed `person_photo_matches` table, and in-memory RAM caches (`load_all_face_records`, `load_all_photo_embeddings`, TTL response dicts).

## Tables (13 Total)

1. **`synced_folders`** — Registered local & Google Photos directories.
   - Columns: `id` (PK), `folder_path` (UNIQUE), `display_name`, `storage_type` (`'internal' | 'external'`, derived from `/Volumes/%` on macOS), `photo_count`, `face_count`, `last_synced_at`, `created_at`, `updated_at`.
   - Index: `idx_synced_folders_last_synced (last_synced_at DESC)`.

2. **`photos`** — Indexed photo metadata, EXIF/GPS, utility & visibility flags.
   - Columns: `id` (PK), `folder_id` (FK → `synced_folders` ON DELETE CASCADE), `path` (UNIQUE), `filename`, `width`, `height`, `mtime`, `taken_at` (`TIMESTAMPTZ`), `file_size` (`BIGINT`), `camera_make`, `camera_model`, `format`, `lens_make`, `lens_model`, `focal_length`, `focal_length_35mm`, `f_number`, `exposure_time`, `iso`, `flash`, `white_balance`, `gps_latitude`, `gps_longitude`, `gps_altitude`, `offset_time`, `software`, `artist`, `copyright`, `description`, `color_space`, `dpi_x`, `dpi_y`, `orientation`, `face_count`, `is_favorite` (`BOOLEAN`), `is_locked` (`BOOLEAN NOT NULL DEFAULT FALSE`), `storage_type`, `utility_category` (`TEXT DEFAULT NULL`), `overall_blur_score` (`DOUBLE PRECISION DEFAULT NULL`), `indexed_at`, `created_at`, `updated_at`.
   - Indexes: `idx_photos_path`, `idx_photos_folder_id`, `idx_photos_is_favorite` (partial `WHERE is_favorite = TRUE`), `idx_photos_storage_type`, `idx_photos_taken_at (taken_at DESC)`, `idx_photos_is_locked` (partial `WHERE is_locked = TRUE`), `idx_photos_utility_category` (partial `WHERE utility_category IS NOT NULL`).
   - **Dropped columns/indexes:** `primary_color`, `dominant_colors`, `color_palette_hex`, and `idx_photos_dominant_colors_gin` were dropped.
   - **Guard:** `is_locked = FALSE` is filtered across DB queries (no UI toggle currently exposed).

3. **`faces`** — Detected faces with 512-D ArcFace embeddings and quality metrics.
   - Columns: `id` (PK), `photo_id` (FK → `photos` ON DELETE CASCADE), `bbox_json`, `det_score`, `embedding` (`BYTEA`, 512×float32), `blur_score`, `yaw_ratio`, `eye_span_ratio`.
   - Index: `idx_faces_photo_id (photo_id)`.

4. **`people`** — Saved named people & multi-member groups.
   - Columns: `id` (PK), `name`, `avatar_path`, `is_pinned` (`BOOLEAN`), `default_threshold` (`DOUBLE PRECISION DEFAULT 0.55`), `embedding` (`BYTEA`), `created_at`, `updated_at`.

5. **`person_references`** — Additional reference face embeddings per saved person (averaged into `people.embedding`).
   - Columns: `id` (PK), `person_id` (FK → `people` ON DELETE CASCADE), `avatar_path`, `embedding` (`BYTEA`), `created_at`.
   - Index: `idx_person_references_person_id (person_id)`.

6. **`person_photo_matches`** — Precomputed face-to-person similarity index.
   - Columns: `person_id` (FK → `people` CASCADE), `photo_id` (FK → `photos` CASCADE), `face_id` (FK → `faces` CASCADE), `similarity` (`DOUBLE PRECISION`), `bbox_json`. PK: `(person_id, face_id)`.
   - Indexes: `idx_ppm_person_sim_photo (person_id, similarity DESC, photo_id)`, `idx_ppm_photo_id (photo_id)`, `idx_ppm_face_id (face_id)`. (Legacy `idx_ppm_person_sim` dropped.)

7. **`person_members`** — Junction table for group timelines.
   - Columns: `group_person_id` (FK → `people` CASCADE), `member_person_id` (FK → `people` CASCADE). PK: `(group_person_id, member_person_id)`.

8. **`photo_embeddings`** — Local CLIP visual embeddings (`512-D`).
   - Columns: `photo_id` (`BIGINT` PK, FK → `photos` ON DELETE CASCADE), `model_name` (default `'Xenova/clip-vit-base-patch32'`), `embedding` (`BYTEA`), `created_at`.

9. **`app_settings`** — Key/value application state (e.g., dismissed face clusters). (Legacy `settings` table dropped.)
   - Columns: `key` (`TEXT` PK), `value` (`TEXT`), `updated_at`.

10. **`albums`** — Manual and smart rule-based albums.
    - Columns: `id` (PK), `title`, `description`, `cover_photo_id` (FK → `photos` ON DELETE SET NULL), `is_smart` (`BOOLEAN DEFAULT FALSE`), `rules_json` (`TEXT DEFAULT NULL`), `created_at`, `updated_at`.

11. **`album_photos`** — Manual album membership and ordering.
    - Columns: `album_id` (FK → `albums` CASCADE), `photo_id` (FK → `photos` CASCADE), `sort_order` (`INTEGER DEFAULT 0`), `added_at`. PK: `(album_id, photo_id)`.
    - Index: `idx_album_photos_album_sort (album_id, sort_order, added_at DESC)`.

12. **`photo_ocr`** — Locally extracted OCR text for full-text search.
    - Columns: `photo_id` (`BIGINT` PK, FK → `photos` ON DELETE CASCADE), `extracted_text` (`TEXT`), `confidence` (`REAL`), `updated_at`.
    - Index: `idx_photo_ocr_fts` — `GIN (to_tsvector('english', extracted_text))`.

13. **`memory_interactions`** — Per-memory daily rotation, save & dismiss state.
    - Columns: `memory_id` (`TEXT` PK), `seen_date` (`DATE`), `saved` (`BOOLEAN`), `dismissed` (`BOOLEAN`), `updated_at`.
