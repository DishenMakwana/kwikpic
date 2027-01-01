# Backend API Reference (`backend/app/main.py`)

All **77** FastAPI endpoints are served at `http://127.0.0.1:8000` and proxied by Next.js via `/api/*`. All DB-backed queries enforce `photos.is_locked = FALSE`.

---

## 1. Health, Stats, Insights & Indexing (11)
- `GET /api/health` — Backend readiness, InsightFace model (`antelopev2`), ONNX providers.
- `GET /api/stats` — Query `fresh: bool = False`. Photo/face counts, `missing_previews`, `synced_folders`, `scan` progress (3s idle cache).
- `GET /api/insights` — Query `folder_id?`, `year?`. Heatmap, exposure histograms, storage/folder sizes, camera/lens leaderboard, largest photos.
- `POST /api/index` — Body `{ folder_path, force=False, concurrency=5 }`. Starts `FolderIndexer` (`source="local"`).
- `POST /api/index/cancel` — Cancels active folder scan.
- `GET /api/index/events` — SSE (`text/event-stream`) streaming live `ScanProgress`.
- `POST /api/previews/generate` — Body `{ folder_id?, concurrency=5 }`. Backfills `2048px` WebP smart previews.
- `GET /api/folders/preview-tree` — Query `folder_path`. Inspects directory tree (max 500 subfolders) vs indexed DB rows.
- `PATCH /api/folders/{folder_id}` — Updates `display_name`.
- `DELETE /api/folders/{folder_id}` — Deletes folder row (cascading photos/faces/matches) and queues media cleanup.
- `POST /api/folders/{folder_id}/reveal` — Reveals folder (`open` on macOS, `explorer` on Windows).

*(Count note: 11 routes in Section 1.)*

---

## 2. Face Search & Studio Photos (3)
- `POST /api/search` — Multipart `file?`, `face_id?`, `threshold=0.55`, `face_index=0`, `face_indices?`. Uses stored 512-D DB embedding for `face_id` or extracts faces from upload; hybrid `person_photo_matches` + NumPy matching; multi-face intersection.
- `POST /api/preview` — Multipart `file`. Converts `.dng` (`sips` on macOS) or `.heic`/`.heif` to JPEG.
- `GET /api/studio/photos` — Fetches candidate photos by `ids` or `album_id` for Collage/Slideshow Studios.

---

## 3. Photos, Media & Batch Actions (14)
- `GET /api/photos` — Query `limit`, `offset`, `order (asc|desc)`, `sort (date|size)`, `folder_id?`, `favorites_only`, `storage_type? (internal|external)`.
- `GET /api/photos/{photo_id}` — Single photo record + metadata.
- `PATCH /api/photos/{photo_id}/favorite` — Body `{ is_favorite: bool }`.
- `POST /api/photos/favorite` — Body `{ photo_ids: int[], is_favorite: bool }`.
- `POST /api/photos/download-zip` — Body `{ photo_ids: int[] }`. Streams temp ZIP (`ZIP_STORED`); falls back to JPEG-encoded `2048px` preview for offline external files (`X-KwikPic-Offline-Previews` header).
- `POST /api/photos/export/preview` — Body `PhotoExportRequest` (1–500 photo IDs, `preset`, `output_format`, `quality`, `max_long_edge`, `metadata_mode`, `keep_original_name`, `suffix`, `collision_policy`, `allow_offline_preview`, `single_file_if_one`). Dry-run coverage, unique output names, GPS warnings, and estimated sizes.
- `POST /api/photos/export` — Body `PhotoExportRequest`. Exports resized/compressed/metadata-controlled copies as a single file (when `single_file_if_one=true` and 1 photo) or temp `ZIP_STORED` archive (max 2 GiB); sets `X-KwikPic-Export-Summary` header and cleans up temp file via `BackgroundTasks`. Preserves original files untouched.
- `POST /api/photos/bulk-delete` — Body `{ photo_ids: int[] }`. Moves files to OS trash via `send2trash`, safely skipping offline external files, removes DB rows & cached media.
- `GET /api/photos/{photo_id}/faces` — Quality-gated face strip (`det_score >= 0.72`, `>= 64px`, `blur >= 4.0`, `yaw <= 0.40`, `eye_span >= 0.24`; saved people always retained).
- `GET /api/photos/{photo_id}/ocr` — Returns `{ photo_id, text, confidence }` from `photo_ocr`.
- `POST /api/photos/{photo_id}/reveal` — Reveals photo in OS file manager (`open -R` / `explorer /select`).
- `GET /api/faces/{face_id}/crop` — Serves `320×320` face crop (`max-age=3600`), lazy fallback to original/preview.
- `GET /api/thumbnails/{photo_id}` — Serves `480px` JPEG thumbnail (`max-age=86400`), lazy generated.
- `GET /api/images/{photo_id}` — Query `prefer_preview=False`. Serves `2048px` WebP preview (when preferred or offline) or full-res image (HEIC/DNG converted on the fly).

*(Count note: 14 routes in Section 3.)*

---

## 4. Hybrid Semantic Search & Explore / Best Shots (7)
- `GET /api/search/semantic` — Query `q` (min 3 chars), `limit (1–500)`, `offset`, `min_score?`, `folder_id?`, `storage_type?`. Parses people/folders/favorites/dates/months/time-of-day/camera/utility intent; pure filter queries use fast SQL pagination; visual queries fuse CLIP (2-template `0.45`/`0.55` LRU 128, mean-centering `alpha=0.25`, adaptive cutoff `z=2.2` + gap `0.045`) with `photo_ocr` FTS/filename/folder via RRF (`k=60`).
- `GET /api/search/semantic/status` — CLIP backfill progress & indexed counts.
- `POST /api/search/semantic/backfill` — Starts background CLIP embedding generation.
- `POST /api/search/semantic/cancel` — Cancels active CLIP backfill.
- `GET /api/explore` — Query `folder_id?`. Scores all 12 curated categories (`weddings`, `portraits`, `nature`, `architecture`, `night`, `food`, `flowers`, `beach-water`, `vehicles`, `pets`, `festivals`, `travel`).
- `GET /api/explore/{slug}` — Query `folder_id?`, `threshold?`, `sort (relevance|date|size)`, `order (asc|desc)`, `limit`, `offset`.
- `GET /api/best-shots` — Query `folder_id?`, `tier (top10|top25|score75|all)`, `focus (all|people|scenic)`, `sort (score|date|size)`, `order (asc|desc)`, `limit (1–500, default 120)`, `offset`, `fresh=False`. 300s backend cache.

---

## 5. People, Groups & Face Clustering (11)
- `GET /api/people` — Query `threshold?`. Sorted by `is_pinned DESC, photo_count DESC`.
- `POST /api/people` — Multipart `file?`, `face_id?`, `name`, `face_index=0`, `threshold=0.55`. Creates person + precomputes `person_photo_matches`.
- `POST /api/people/group` — Body `{ name, member_ids }`. Creates group + `person_members` + grid avatar (`2×1`/`2×2`/`3×2`/`3×3`).
- `GET /api/people/clusters` — Clusters unnamed faces into `Suggested People`.
- `POST /api/people/clusters/dismiss` — Persists dismissed cluster signature in `app_settings`.
- `GET /api/people/{person_id}` — Query `threshold?`, `order`, `limit`, `offset`, `folder_id?`, `only (bool)`. Returns person, SQL-paginated timeline, and folder match counts.
- `POST /api/people/{person_id}/recompute` — Recomputes `person_photo_matches`.
- `POST /api/people/{person_id}/references` — Multipart `file`, `face_index=0`, `threshold?`. Adds reference embedding, averages, recomputes matches.
- `PATCH /api/people/{person_id}` — Body `{ name?, is_pinned?, default_threshold? }`.
- `DELETE /api/people/{person_id}` — Deletes person & avatar file.
- `GET /api/people/{person_id}/avatar` — Serves avatar (`max-age=0, must-revalidate`).

---

## 6. Places, Memories & Culling (8)
- `GET /api/places/points` — Query `folder_id?`, `person_id?`. Returns geotagged `{ total_points, points }`.
- `GET /api/places/photos` — Query `min_lat`, `max_lat`, `min_lng`, `max_lng`, `folder_id?`, `person_id?`, `limit`, `offset`.
- `GET /api/memories` — Query `month?`, `day?`, `refresh=False`. Returns `{ generated_at, memories, saved_memories }`.
- `POST /api/memories/{memory_id}/seen` — Sets `seen_date = today` in `memory_interactions`; clears `memories_cache`.
- `POST /api/memories/{memory_id}/save` — Body `{ saved: bool }`. Updates `memory_interactions.saved`.
- `POST /api/memories/{memory_id}/dismiss` — Marks memory dismissed in `memory_interactions`.
- `GET /api/culling/groups` — Query `folder_id?`, `mode (all|bursts|duplicates)`, `min_similarity=0.90`, `dup_similarity?`, `max_gap_seconds=5`, `order`, `sort`, `limit=40`, `offset=0`.
- `POST /api/culling/rescan` — Body `CullingRescanRequest`. Recomputes duplicate/burst groups.

---

## 7. Albums & Smart Albums (9)
- `GET /api/albums` — Lists all manual & smart albums.
- `POST /api/albums/smart-preview` — Body `SmartAlbumRules`. Live preview of matching photos without saving.
- `POST /api/albums` — Body `CreateAlbumRequest` (`title`, `description`, `photo_ids`, `is_smart`, `rules`). Persists smart rules in `albums.rules_json` (`TEXT`).
- `GET /api/albums/{album_id}` — Returns album details & photos.
- `PATCH /api/albums/{album_id}` — Updates title, description, cover photo, or smart rules.
- `DELETE /api/albums/{album_id}` — Deletes album.
- `POST /api/albums/{album_id}/photos` — Adds photos to manual album.
- `DELETE /api/albums/{album_id}/photos` — Removes photos from manual album.
- `GET /api/albums/{album_id}/download` — Streams album ZIP archive.

---

## 8. Utilities & Local OCR (5)
- `GET /api/utilities/summary` — Query `blur_threshold=75.0`, `fresh=False`. Counts per category (`60s` backend cache).
- `GET /api/utilities/photos` — Query `category (all|whatsapp|screenshot|document|blurry)`, `q?`, `sort (date|size)`, `order (desc|asc)`, `blur_threshold=75.0`, `limit=100`, `offset=0`.
- `POST /api/utilities/scan` — Body `{ force: bool }`. Starts `UtilitiesBackfillService`.
- `GET /api/utilities/status` — Returns utilities scan progress.
- `POST /api/utilities/cancel` — Cancels active utilities scan.

---

## 9. Google Photos Multi-Account Sync (9)
- `POST /api/google-takeout/import` — Body `{ source_path, dest_dir?, account_label }`. Starts Takeout import + `source="google_photos"` index.
- `GET /api/google-takeout/status` — Takeout importer progress.
- `GET /api/google/accounts` — Returns `{ configured, default_dest_dir, accounts }`.
- `POST /api/google/auth/start` — Body `{ redirect_uri }`. Starts OAuth flow.
- `POST /api/google/auth/callback` — Body `{ code, state, redirect_uri }`. Stores token in `google_accounts/<email>.json`.
- `DELETE /api/google/accounts/{email}` — Disconnects account.
- `POST /api/google/picker/session` — Body `{ email }`. Creates Google Photos Picker session.
- `POST /api/google/picker/sync` — Body `{ email, session_id, dest_dir? }`. Parallel downloads (`ThreadPoolExecutor(6)`) + auto-index.
- `GET /api/google/picker/status` — Picker sync progress.

*(Total verified count: 11 + 3 + 12 + 7 + 11 + 8 + 9 + 5 + 9 = **75** endpoints.)*
