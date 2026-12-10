# Database Schema (`kwikpic` PostgreSQL)

## Tables
- `synced_folders`: `id`, `folder_path` (unique), `display_name`, `storage_type` (`internal` | `external`), `last_synced_at`, `created_at`, `updated_at`.
- `photos`: `id`, `folder_id` (FK -> `synced_folders`), `path` (unique), `filename`, `width`, `height`, `mtime`, `taken_at` (`TIMESTAMPTZ`), `file_size`, EXIF/GPS columns, `storage_type`, `face_count`, `is_favorite`, `indexed_at`.
- `faces`: `id`, `photo_id` (FK -> `photos` ON DELETE CASCADE), `bbox_json`, `det_score`, `embedding` (`BYTEA`, 512×float32), `blur_score`, `yaw_ratio`, `eye_span_ratio`.
- `people`: `id`, `name`, `avatar_path`, `embedding` (`BYTEA`), `is_pinned`, `default_threshold`, `created_at`, `updated_at`.
- `person_references`: `id`, `person_id`, `avatar_path`, `embedding` (`BYTEA`), `created_at`.
- `person_photo_matches`: `(person_id, photo_id, face_id)` with `similarity`, `bbox_json`.
- `person_members`: `(group_person_id, member_person_id)` for couple/group timelines.
