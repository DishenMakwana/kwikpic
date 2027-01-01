---
name: face-search
description: Local multi-face similarity search using InsightFace antelopev2 (512-D embeddings), tiled detection, RAW/HEIC/DNG preview conversion, and precomputed saved-person fast paths. Use when working on the home search page (/), POST /api/search, POST /api/preview, GET /api/faces/{id}/crop, or FaceEngine detection/pose/blur scoring.
status: Verified
routes: ["/"]
apis: ["POST /api/search", "POST /api/preview", "GET /api/faces/{id}/crop", "GET /api/photos/{photo_id}/faces"]
tables: ["photos", "faces", "people", "person_references", "person_photo_matches"]
mvs: []
last_verified: "2026-12-29"
---

# Feature: Face Search (`face-search`)

## Scope & Boundaries

- **Use when** modifying reference-image face detection, single-face or multi-face matching, `POST /api/search`, `POST /api/preview`, `GET /api/faces/{face_id}/crop`, `FaceEngine`, face pose/blur quality metrics, or the `/` home search UI.
- **Do NOT use when** modifying saved people CRUD, group people creation, or unknown-face clustering (see `people-and-clustering`); natural-language CLIP/OCR search or gallery browsing (see `gallery-and-semantic-search`); or folder scanning/indexing and lightbox viewing (see `photo-library-and-lightbox`).

## A. Feature Overview & Page Docs

The Face Search feature is the primary entry point of KwikPic at `/`. Users upload or capture a reference image (including RAW `.dng` and Apple `.heic`/`.heif`), select one or more detected faces (or click directly from a saved/detected `face_id` crop via `/?face_id=<id>`), tune the cosine similarity threshold, and retrieve matching library photos ranked by capture date or similarity score with per-face bounding-box overlays.

When a reference face matches a saved person in `people` at `identity_threshold >= 0.70` and the requested `threshold >= settings.precompute_min_threshold` (`0.25`), the backend skips full-matrix scanning and serves precomputed rows directly from `person_photo_matches` (hybrid mode combines precomputed hits for saved faces with vectorized NumPy dot products for ad-hoc faces).

- Page Doc: [home-face-search.md](../../pages/home-face-search.md) — Route `/` (`frontend/src/app/(home)/page.tsx`)

## B. Complete Functionality

- **Reference Upload & Camera Capture:** Accepts drag-and-drop/file upload or live webcam capture (`ReferenceUploader.tsx`, `CameraCaptureModal.tsx`). Converts `.heic`, `.heif`, and `.dng` uploads into browser-renderable JPEG (max edge `2048px`, quality `92`) via `POST /api/preview`.
- **Multi-Scale & Tiled Face Detection:** `FaceEngine.extract_faces()` runs InsightFace `antelopev2` at `det_size=(1600, 1600)` and `det_thresh=0.35`, adds a coarse `640×640` pass for large foreground faces missed at high resolution, and runs overlapping `2×2` tiles (`7.5%` pad on each axis) when `max(h, w) >= 2000`.
- **Single-Face & Multi-Face Search:** Supports `face_index` (single), comma-separated `face_indices` (multi-person co-appearance search requiring distinct faces in the same photo), or direct `face_id` lookup without re-uploading bytes.
- **Precomputed Saved-Person Fast Path:** Matches each selected reference face against `people`/`person_references` embeddings; single-face saved matches query `db.get_person_timeline()`, while multi-face matches blend `db.get_person_face_hits()` with vectorized NumPy cosine similarity.
- **Multi-Occurrence Highlighting:** Reports both the primary assigned `bbox` and all matching occurrences (`bboxes` and `matched_faces`) in each photo so collages containing the same person multiple times highlight every match.
- **Face Crop Thumbnails:** `GET /api/faces/{face_id}/crop` serves cached `320px` JPEG avatars from `data/face_crops/{face_id}.jpg`, generating lazily from the original image or falling back to `data/previews/{photo_id}.webp` when an external drive is offline.
- **Bulk Selection & Actions:** Integrates `usePhotoActions` + `SelectionDock` for shift-range selection, favorite toggles (`PATCH /api/photos/{id}/favorite`, `POST /api/photos/favorite`), ZIP download (`POST /api/photos/download-zip`), and trash-safe bulk delete (`POST /api/photos/bulk-delete`).
- **URL State Sync:** Syncs `sort` (`date` | `similarity`), `order` (`asc` | `desc`), and optional `face_id` query parameters in `FaceSearchClient.tsx`.

## C. Business Logic & Key Formulas

### 1. Detection, Filtering & Deduplication (`face_engine.py`, `main.py`)
- **Providers:** `["CoreMLExecutionProvider", "CPUExecutionProvider"]` filtered by `ort.get_available_providers()`, falling back to `["CPUExecutionProvider"]`.
- **Reference Face Filter:** `_filter_reference_faces(faces, min_score=0.55)` retains all detected faces with `det_score >= 0.55`; if none qualify, keeps `[faces[0]]`.
- **IoU Deduplication:**
  ```text
  iou(a, b) = area(intersect(a, b)) / (area(a) + area(b) - area(intersect(a, b)))
  ```
  Sorts candidates by `det_score DESC` and discards any candidate with `iou(candidate.bbox, kept.bbox) > 0.45`.
- **Coarse Pass (`_extract_coarse_missing`):** Runs `det_model.detect(image_bgr, input_size=(640, 640), max_num=0, metric="default")`; skips boxes with `iou > 0.45` against existing detections, then executes non-detection models (landmark + recognition) on newly caught foreground faces.
- **2×2 Tiled Pass:** Triggered when `tiled_detection == True` and `max(h, w) >= 2000`. Splits image at `(w // 2, h // 2)` with `pad_x = int(w * 0.075)` and `pad_y = int(h * 0.075)` and offsets tile `bbox` and `kps` back into full-image coordinates.

### 2. Face Pose & Blur Quality Metrics (`face_engine.py`)
- **5-Point Pose (`compute_pose_metrics`):** Given landmarks `[left_eye, right_eye, nose, left_mouth, right_mouth]`:
  ```text
  eye_dist       = max(0.0, max(left_eye.x, right_eye.x) - min(left_eye.x, right_eye.x))
  eye_mid_x      = 0.5 * (left_eye.x + right_eye.x)
  yaw_ratio      = abs(nose.x - eye_mid_x) / max(eye_dist, 1.0)
  eye_span_ratio = eye_dist / max(1.0, bbox[2] - bbox[0])
  ```
  If fewer than 3 landmarks exist, returns `(1.0, 0.0)`.
- **Inner-Face Blur (`compute_face_blur_score`):** Insets `bbox` by `15%` on each side (ignoring bokeh edges), rejects patches `<= 4px`, converts to grayscale, resizes to `160×160` (`cv2.INTER_AREA`), and computes `round(float(cv2.Laplacian(norm_patch, cv2.CV_64F).var()), 2)`.

### 3. Similarity Search & Multi-Face Assignment (`main.py`)
- **Cosine Similarity (`FaceEngine.cosine_similarities`):** L2-normalizes query `q` and executes vectorized `matrix @ q` over float32 normalized 512-D embeddings.
- **Reference Upload LRU Cache:** `ref_cache` (`OrderedDict`, max `16` entries) keyed by `sha256(raw_bytes)`.
- **Precomputed Saved-Person Lookup:** When `threshold >= settings.precompute_min_threshold` (`0.25`), calls `db.find_matching_saved_person(embedding, identity_threshold=0.70)`.
  - Single-face hit: serves `db.get_person_timeline(person_id, threshold)` directly (`used_precomputed = True`).
  - Multi-face / non-saved: gathers candidate `(sim, ref_index, face_id, bbox, rec)` tuples with `sim >= threshold` per photo; requires `len(per_ref) >= len(selected_indices)`.
- **Greedy Distinct Assignment:** Sorts all `(sim, ref_index, face_id)` pairs descending and assigns each `ref_index` and `face_id` at most once until `len(assigned) == len(selected_indices)`.
- **Match Score & Secondary Occurrences:**
  ```text
  photo_similarity = round(sum(item.sim for item in assigned) / len(assigned), 4)
  ```
  All faces exceeding `threshold` (even duplicates of the same `ref_index`) are retained in `matched_faces` keyed by `face_id` at each face's highest-similarity `ref_index`.
- **Default Sort Order:** `(taken_at_timestamp, similarity)` descending.

### 4. Face Strip & Crop Thresholds (`config.py`)
- `default_threshold = 0.55`
- `precompute_min_threshold = 0.25`
- `face_strip_min_det_score = 0.72`
- `face_strip_min_size_px = 64`
- `face_strip_min_blur_score = 4.0`
- `face_strip_max_yaw_ratio = 0.40`
- `face_strip_min_eye_span_ratio = 0.24`

## D. End-to-End Execution Flow

```mermaid
sequenceDiagram
    participant U as Browser (/)
    participant N as Next.js SSR / Client
    participant A as FastAPI (main.py)
    participant E as FaceEngine (antelopev2)
    participant DB as PostgreSQL + RAM Cache

    U->>N: Upload image (or ?face_id=N)
    opt HEIC / HEIF / DNG upload
        N->>A: POST /api/preview
        A-->>N: Converted JPEG (max 2048px, q=92)
    end
    N->>A: POST /api/search (file|face_id, threshold, face_index|face_indices)
    alt file upload
        A->>A: Check ref_cache (SHA-256, LRU 16)
        A->>E: extract_faces(bgr) [1600 + 640 + 2x2 tiles]
        E-->>A: DetectedFace[] (bbox, det_score, 512-D emb)
    else face_id
        A->>DB: load_all_face_records()
    end
    A->>DB: find_matching_saved_person(emb, 0.70) [if threshold >= 0.25]
    alt Single saved person hit
        A->>DB: get_person_timeline(person_id, threshold)
    else Multi-face or ad-hoc face
        A->>DB: get_person_face_hits() + load_all_face_records()
        A->>E: cosine_similarities(query_emb, matrix)
        A->>A: Greedy distinct assignment + avg similarity
    end
    A-->>N: SearchResponse (matches, matched_people, reference.faces, search_ms)
    N->>A: GET /api/faces/{face_id}/crop (lazy 320px JPEG)
    N-->>U: ResultsGrid + bounding-box overlays
```

## E. Key Types & Interfaces

From `frontend/src/types/face-search.ts`:

```typescript
export interface ReferenceFace {
  index: number;
  bbox: [number, number, number, number];
  det_score: number;
}

interface MatchedFaceBox {
  ref_index: number;
  bbox: [number, number, number, number];
  similarity: number;
}

export interface SearchMatch {
  photo_id: number;
  path: string;
  filename: string;
  utility_category?: UtilityCategory | null;
  width: number;
  height: number;
  taken_at: string | null;
  file_size: number;
  camera_make: string | null;
  camera_model: string | null;
  format: string | null;
  is_favorite?: boolean;
  storage_type?: "internal" | "external";
  bbox: [number, number, number, number];
  bboxes?: [number, number, number, number][];
  matched_faces?: MatchedFaceBox[];
  similarity: number;
}

interface MatchedPersonSummary {
  ref_index: number;
  person_id: number;
  name: string;
}

export interface SearchResponse {
  threshold: number;
  selected_face_index: number;
  selected_face_indices?: number[];
  search_ms?: number;
  used_precomputed?: boolean;
  matched_people?: MatchedPersonSummary[];
  reference: {
    width: number;
    height: number;
    faces: ReferenceFace[];
  };
  total_indexed_faces: number;
  matches: SearchMatch[];
}

export interface PhotoFaceItem {
  face_id: number;
  photo_id: number;
  bbox: [number, number, number, number];
  det_score: number;
  person: PhotoFacePerson | null;
}

export interface FaceColorStyle {
  hex: string;
}
```

## F. Frontend & Backend Implementation

- **Routes:** `frontend/src/app/(home)/page.tsx` (`dynamic = "force-dynamic"`, SSR fetches `getLibraryStats()`), `frontend/src/app/(home)/loading.tsx`.
- **Components:** `FaceSearchClient.tsx`, `ReferenceUploader.tsx`, `CameraCaptureModal.tsx`, `ResultsGrid.tsx`, `PhotoLightbox.tsx`, `SelectionDock.tsx`, `ConfirmDeleteModal.tsx`, `Sidebar.tsx`.
- **Hooks & Helpers:** `hooks/usePhotoActions.ts`, `hooks/useRangeSelect.ts`, `lib/api.ts` (`searchByFace`, `fetchStats`), `lib/face-colors.ts` (`#34D399` single-face emerald; 10-color pastel palette for multi-face boxes).
- **Backend Endpoints (`backend/app/main.py`):**
  - `POST /api/search` — Multipart form (`file`, `threshold`, `face_index`, `face_indices`, `face_id`).
  - `POST /api/preview` — Converts uploaded RAW/HEIC/DNG into JPEG (`max 2048px`, `quality=92`).
  - `GET /api/faces/{face_id}/crop` — Lazy `320px` JPEG crop (`Cache-Control: public, max-age=3600`).
  - `GET /api/photos/{photo_id}/faces` — Quality-filtered face strip for lightbox (runs deferred pose/blur backfill via `detect_pose_map` when `needs_quality_check` is true).
- **Backend Services & DB Methods:** `app/services/face_engine.py` (`FaceEngine`, `compute_pose_metrics`, `compute_face_blur_score`), `app/db.py` (`load_all_face_records`, `find_matching_saved_person`, `get_person_timeline`, `get_person_face_hits`, `get_face_with_photo`, `get_photo_faces_with_people`, `update_face_quality`).
- **Caches:**
  - `Database._records_cache` & `_matrix_cache` (RAM float32 `(N, 512)` matrix warmed at FastAPI lifespan startup via `_warm_up()`).
  - `ref_cache` (`OrderedDict`, max `16` entries, keyed by SHA-256 of reference image bytes).
  - Disk cache: `data/face_crops/{face_id}.jpg`.

## G. Database Structure & Materialized Views

KwikPic uses **`mvs: []` — no PostgreSQL Materialized Views**. Acceleration relies on RAM matrices (`_records_cache`, `_matrix_cache`), `ref_cache`, disk crops, and the precomputed `person_photo_matches` table.

| Table | Key Columns & Constraints | Relevant Indexes |
| :--- | :--- | :--- |
| `photos` | `id SERIAL PK`, `folder_id FK -> synced_folders`, `path UNIQUE`, `width`, `height`, `mtime`, `taken_at TIMESTAMPTZ`, `file_size BIGINT`, `is_favorite BOOLEAN`, `is_locked BOOLEAN DEFAULT FALSE`, `storage_type TEXT` | `idx_photos_path`, `idx_photos_folder_id`, `idx_photos_taken_at`, `idx_photos_is_locked` (partial `WHERE is_locked = TRUE`) |
| `faces` | `id SERIAL PK`, `photo_id FK -> photos ON DELETE CASCADE`, `bbox_json TEXT`, `det_score DOUBLE PRECISION`, `embedding BYTEA` (512 float32), `blur_score`, `yaw_ratio`, `eye_span_ratio`, `is_cluster_dismissed BOOLEAN DEFAULT FALSE` | `idx_faces_photo_id` |
| `people` | `id SERIAL PK`, `name TEXT`, `avatar_path TEXT`, `is_pinned BOOLEAN`, `default_threshold DOUBLE PRECISION DEFAULT 0.55`, `embedding BYTEA` | PK |
| `person_references` | `id SERIAL PK`, `person_id FK -> people ON DELETE CASCADE`, `avatar_path TEXT`, `embedding BYTEA` | `idx_person_references_person_id` |
| `person_photo_matches` | `PRIMARY KEY (person_id, face_id)`, `photo_id FK -> photos ON DELETE CASCADE`, `similarity DOUBLE PRECISION`, `bbox_json TEXT` | `idx_ppm_person_sim_photo (person_id, similarity DESC, photo_id)`, `idx_ppm_photo_id`, `idx_ppm_face_id` |

> Dominant color columns (`primary_color`, `dominant_colors`, `color_palette_hex`) were dropped from `photos` in `_init_schema()`.

## H. Edge Cases, Guardrails & Verification

- **Locked Photos Guard:** `load_all_face_records()`, `get_person_timeline()`, and `get_person_face_hits()` all enforce `p.is_locked = FALSE`. Never remove this filter.
- **No Faces / Corrupt Image:** Empty upload, corrupt bytes, or zero detected faces return HTTP `400`. Unknown `face_id` returns HTTP `404`.
- **Nested `antelopev2` Zip Fix:** `FaceEngine._flatten_nested_model_dir()` automatically flattens `~/.insightface/models/antelopev2/antelopev2/*.onnx` on first load.
- **Offline External Drives:** `GET /api/faces/{face_id}/crop` scales `bbox` to `data/previews/{photo_id}.webp` dimensions (`pw / orig_w`, `ph / orig_h`) when the original file is missing; returns HTTP `404` only if both original and preview are missing.
- **Model/Cache Invalidations:** Any photo/folder deletion or index upsert calls `db.invalidate_face_cache()` so `_matrix_cache` never contains stale rows.
- **Verification Commands:**
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && bun x knip
  cd backend && uv run pytest -v tests/test_api.py
  ```

## I. Source Code References

| File | Responsibility |
| :--- | :--- |
| `backend/app/services/face_engine.py` | InsightFace `antelopev2` wrapper, coarse/tiled detection, IoU dedup, pose/blur metrics, cosine similarity |
| `backend/app/config.py` | Detection, threshold, and face-strip quality constants |
| `backend/app/main.py` | `POST /api/search`, `POST /api/preview`, `GET /api/faces/{face_id}/crop`, `GET /api/photos/{photo_id}/faces`, `ref_cache` |
| `backend/app/db.py` | `load_all_face_records`, `find_matching_saved_person`, `get_person_timeline`, `get_person_face_hits`, `get_face_with_photo` |
| `frontend/src/app/(home)/page.tsx` | SSR entrypoint for `/` with `dynamic = "force-dynamic"` |
| `frontend/src/components/FaceSearchClient.tsx` | Main face search UI, URL param sync, sorting, selection dock, lightbox integration |
| `frontend/src/components/ReferenceUploader.tsx` | File upload, RAW/HEIC preview flow, interactive face selector |
| `frontend/src/components/CameraCaptureModal.tsx` | Live webcam reference capture |
| `frontend/src/components/ResultsGrid.tsx` | Responsive results grid with matched face bounding-box overlays |
| `frontend/src/lib/face-colors.ts` | Emerald single-face (`#34D399`) and 10-color pastel multi-face palette |
| `frontend/src/lib/api.ts` | Client API wrapper (`searchByFace`, `fetchStats`) and cache invalidation |
| `frontend/src/types/face-search.ts` | `SearchMatch`, `SearchResponse`, `ReferenceFace`, `PhotoFaceItem`, `FaceColorStyle` |
