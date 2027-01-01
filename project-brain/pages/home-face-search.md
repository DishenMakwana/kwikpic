# Page: Home / Face Search (`/`)

## 1. Route, Entrypoint & Implemented Features

- **Route:** `/`
- **Page File:** `frontend/src/app/(home)/page.tsx` (`export const dynamic = "force-dynamic"`)
- **Loading Skeleton:** `frontend/src/app/(home)/loading.tsx` -> `<FaceSearchSkeleton />` (imported from `frontend/src/components/PageSkeletons.tsx`)
- **Owning Feature Doc:** [`project-brain/features/face-search/README.md`](../features/face-search/README.md)
- **URL Search Params:**

| Param | Allowed Values | Default | Reader | Writer |
| :--- | :--- | :--- | :--- | :--- |
| `sort` | `date` \| `similarity` | `date` | `FaceSearchClient.tsx` | `router.replace` on mount if missing & on `handleSortChange` |
| `order` | `desc` \| `asc` | `desc` | `FaceSearchClient.tsx` | `router.replace` on mount if missing & on `handleSortChange` |
| `face_id` | Positive integer (`/^\d+$/`) | `null` | `FaceSearchClient.tsx` -> `ReferenceUploader` (`initialFaceId`) | Linked from `/people` Suggested People ("Preview matches") or lightbox |

- **Implemented Features:**
  - Drag-and-drop / file-picker reference portrait upload (`image/*,.heic,.heif,.dng`) with automatic server-side RAW/HEIC/DNG conversion to JPEG via `POST /api/preview`.
  - Live webcam capture modal (`CameraCaptureModal.tsx`).
  - Automatic face detection & interactive multi-face bounding-box selector on the reference image (select a single face or click **All Faces** to intersect matches where all selected faces co-occur distinctly).
  - Direct face-ID deep-link search (`/?face_id=<id>`) loading the cached face crop via `GET /api/faces/{face_id}/crop` and searching directly against its indexed 512-D embedding.
  - Similarity threshold slider (`0.20`–`0.80`) with **Balanced** (`0.40`) and **Strict** (`0.55`, initial state) presets.
  - One-click **Save to People** form creating a named person and precomputing `person_photo_matches` rows.
  - Results view (`ResultsGrid.tsx`) with Timeline / Masonry / Grid view modes, Date vs Similarity sorting, Ascending/Descending toggle, optional face bounding-box overlay (`showBoxes`, default `true`), match latency readout (`search_ms`), and total indexed face count.
  - Favorite toggle (single & bulk), Shift/Cmd/Ctrl range selection (`usePhotoActions` + `useRangeSelect`), floating `SelectionDock`, bulk ZIP download (`POST /api/photos/download-zip` with offline Smart Preview `.jpg` fallback), bulk delete to Trash (`send2trash` via `POST /api/photos/bulk-delete` with `ConfirmDeleteModal`), and full-screen `PhotoLightbox`.
  - Dismissible amber notice banner (e.g., skipped offline external photos on delete or offline Smart Previews included in ZIP) and error banner.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
sequenceDiagram
    participant U as Browser (/)
    participant SSR as app/(home)/page.tsx
    participant SS as lib/statsService.ts
    participant API as FastAPI main.py
    participant FE as FaceEngine (antelopev2)
    participant DB as PostgreSQL + RAM Cache

    U->>SSR: GET /?sort=date&order=desc&face_id=42
    SSR->>SS: getLibraryStats()
    SS->>API: GET /api/stats (on cache miss)
    API->>DB: get_summary_counts() + get_synced_folders()
    DB-->>API: counts & folder metadata
    API-->>SS: LibraryStats
    SSR-->>U: FaceSearchClient(initialStats)

    Note over U,API: Optional RAW/HEIC/DNG conversion
    U->>API: POST /api/preview (multipart file)
    API-->>U: image/jpeg (max 2048px, quality 92)

    Note over U,DB: Face search execution
    U->>API: POST /api/search (file|face_id, threshold, face_indices)
    par Reference Extraction (SHA-256 LRU 16)
        API->>FE: extract_faces(bgr) (1600x1600 + 640x640 + 2x2 tiles >=2000px)
        FE-->>API: DetectedFace[] (512-D L2-norm embeddings)
    and Index Load (RAM cached)
        API->>DB: load_all_face_records()
        DB-->>API: (records, matrix[N, 512])
    end
    API->>DB: find_matching_saved_person(emb, 0.70) (if threshold >= 0.25)
    alt Single selected face matches saved person
        API->>DB: get_person_timeline(person_id, threshold)
    else Multi-face or unsaved face
        API->>FE: cosine_similarities(query, matrix)
        API->>API: greedy distinct face-to-ref assignment & avg similarity
    end
    API-->>U: SearchResponse (matches, search_ms, reference, matched_people)
    U->>U: ResultsGrid sorts copy & renders Timeline/Masonry/Grid
```

---

## 3. Function-by-Function Deep Walkthroughs

### `HomePage()` (`frontend/src/app/(home)/page.tsx`)
- **Source & Signature:** `export default async function HomePage(): Promise<JSX.Element>`
- **Input Variables:** None (`searchParams` are read client-side in `FaceSearchContent` wrapped in `<Suspense>`).
- **Step-by-Step Logic:**
  1. Calls `await getLibraryStats().catch(() => null)` so SSR never crashes if FastAPI is still booting.
  2. Passes `initialStats` into `<FaceSearchClient initialStats={initialStats} />`.
- **Return -> UI Mapping:** `initialStats` -> `Sidebar` photo/face counts and synced folder list.

### `FaceEngine.extract_faces(image_bgr)` (`backend/app/services/face_engine.py`)
- **Source & Signature:** `def extract_faces(self, image_bgr: np.ndarray) -> list[DetectedFace]`
- **Input Variables:**

| Variable | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `image_bgr` | `np.ndarray` | required | OpenCV BGR image array decoded from upload |
| `self.det_size` | `tuple[int, int]` | `(1600, 1600)` | Primary SCRFD detection input resolution (`settings.det_size`) |
| `self.det_thresh` | `float` | `0.35` | Detection confidence floor (`settings.det_thresh`) |
| `self.tiled_detection` | `bool` | `True` | Enables 2x2 overlapping tiles when `max(h, w) >= 2000` |

- **Step-by-Step Logic & Precedence:**
  1. Calls `_extract_raw(image_bgr)` at `1600x1600`.
  2. Runs `_extract_coarse_missing(image_bgr, all_faces, coarse_size=(640, 640))` to recover large foreground faces that high-res detectors can miss; skips any bbox with IoU `> 0.45` against existing detections.
  3. If `tiled_detection` is true and `max(h, w) >= 2000`, splits the frame into 4 overlapping quadrants with `pad_x = int(w * 0.075)`, `pad_y = int(h * 0.075)`, runs `_extract_raw` on each tile, and offsets `bbox` and `kps` back to full-image coordinates.
  4. Deduplicates all faces with `_deduplicate_faces(all_faces, iou_threshold=0.45)` sorted descending by `det_score`.
- **Mathematical Formula & Thresholds:**
  - L2 normalization: $\hat{e} = e / \|e\|_2$ (when $\|e\|_2 > 0$).
  - Reference face filter in `main.py` (`_filter_reference_faces`): keeps faces with `det_score >= 0.55`; if none qualify, falls back to `[faces[0]]` (highest confidence).
  - Cosine similarity (`cosine_similarities`): $s_i = M_i \cdot \hat{q}$ for L2-normalized `(N, 512)` matrix $M$.
- **Return -> UI Mapping:** `reference.faces[]` (`index`, `bbox`, `det_score`) -> interactive bounding boxes inside `ReferenceUploader`.

### `search_faces(...)` (`backend/app/main.py`, `POST /api/search`)
- **Source & Signature:** `async def search_faces(file, threshold=0.55, face_index=0, face_indices=None, face_id=None) -> dict`
- **Input Variables:**

| Variable | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `file` | `UploadFile \| None` | `None` | Uploaded portrait or converted JPEG (required unless `face_id` set) |
| `threshold` | `float` | `0.55` | Cosine similarity cutoff (`settings.default_threshold`) |
| `face_index` | `int` | `0` | Fallback single reference face index |
| `face_indices` | `str \| None` | `None` | Comma-separated selected face indices (e.g. `"0,1"`) |
| `face_id` | `int \| None` | `None` | Existing DB face ID for instant deep-link search |

- **Step-by-Step Logic & Precedence:**
  1. If `face_id` is supplied, loads `(records, matrix)` from `db.load_all_face_records()` and constructs a synthetic `ref_face` with `matrix[found_idx]` and `320x320` dimensions (skipping image decoding & InsightFace inference).
  2. Otherwise reads bytes, hashes with SHA-256, checks `ref_cache` (`OrderedDict`, max `16` entries), and runs `_extract_reference()` in parallel with `db.load_all_face_records()`.
  3. Parses `face_indices` clamped to `[0, len(ref_faces) - 1]`, deduplicating order.
  4. When `threshold >= settings.precompute_min_threshold` (`0.25`), calls `db.find_matching_saved_person(emb, 0.70)` for each selected face index.
  5. **Fast Path (single face + saved person match):** returns `db.get_person_timeline(person_id, threshold)` with `used_precomputed: true`.
  6. **General Path (multi-face or unsaved face):** gathers per-ref hits from `get_person_face_hits` (if saved) or vectorized `face_engine.cosine_similarities`. Keeps only photos containing hits for **every** selected reference face (`len(per_ref) == len(selected_indices)`). Assigns distinct DB faces to distinct reference faces greedily in descending similarity order. Computes photo similarity as the arithmetic mean of the assigned pairs; populates `matched_faces` and `bboxes` with all matching face occurrences (so collages highlight every appearance).
  7. Sorts matches by `(taken_at_timestamp, similarity)` descending and attaches `search_ms`.
- **Worked Pseudocode (Multi-face greedy assignment):**
  ```python
  all_pairs = sorted(
      [(sim, r_idx, fid, bbox, rec) for r_idx, hits in per_ref.items() for (fid, sim, bbox, rec) in hits],
      key=lambda x: x[0], reverse=True
  )
  used_refs, used_faces, assigned = set(), set(), []
  for sim, r_idx, fid, bbox, rec in all_pairs:
      if r_idx in used_refs or fid in used_faces:
          continue
      used_refs.add(r_idx); used_faces.add(fid); assigned.append((r_idx, sim, bbox, rec))
      if len(assigned) == len(selected_indices):
          break
  if len(assigned) == len(selected_indices):
      photo_similarity = round(sum(a[1] for a in assigned) / len(assigned), 4)
  ```
- **Return -> UI Display Mapping:**

| Return Field | UI Display |
| :--- | :--- |
| `search_ms` | Subtitle latency: `in 12.4 ms` (`ResultsGrid.tsx`) |
| `total_indexed_faces` | Subtitle: `Searched N faces` (`ResultsGrid.tsx`) |
| `reference.width` / `reference.height` / `reference.faces` | Face selector overlay boxes (`ReferenceUploader.tsx`) |
| `selected_face_indices` | Active highlighted face indices (`FaceSearchClient.tsx`) |
| `matches[]` | Timeline / Masonry / Grid cards & `PhotoLightbox` |
| `matched_people` | Backend metadata (returned in DTO for precomputed hit tracing) |
| `used_precomputed` | Backend metadata indicating whether `person_photo_matches` fast path ran |

### `ResultsGrid` Client Sort & Masonry (`frontend/src/components/ResultsGrid.tsx`)
- **Inputs:** `matches`, `sortBy` (`date` \| `similarity`), `sortOrder` (`asc` \| `desc`), `columnCount` (`2` `<768px`, `3` `>=768px`, `4` `>=1280px`, `5` `>=1536px`).
- **Sorting Logic:** Copies `matches` and sorts by `similarity` (tie-break `taken_at` desc) or `taken_at` (tie-break `filename` in direction `dir`).
- **Masonry Distribution:** Greedy shortest-column placement using `aspect = height / width` (fallback `1`).

---

## 4. UI-to-Code Lineage Matrix

| UI Element / Card / Control | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Sidebar counts & folders | `Sidebar.tsx` | `LibraryStats.photo_count`, `face_count`, `synced_folders` | `getLibraryStats()` / `db.get_summary_counts()` | `GET /api/stats` (`photos`, `faces`, `synced_folders`) |
| Portrait dropzone & RAW preview | `ReferenceUploader.tsx` | `Blob` -> `ObjectURL` | `convertToBrowserImage()` / `load_pil_image()` | `POST /api/preview` |
| Reference face bounding boxes | `ReferenceUploader.tsx` | `reference.faces[].bbox`, `det_score` | `FaceEngine.extract_faces()` + `_filter_reference_faces(0.55)` | `POST /api/search` |
| Deep-link face crop preview | `ReferenceUploader.tsx` | JPEG bytes | `faceCropUrl(faceId)` | `GET /api/faces/{face_id}/crop` |
| Threshold slider & presets | `ReferenceUploader.tsx` | `threshold` (`0.20`–`0.80`) | `handlePresetClick()` (`Balanced=0.40`, `Strict=0.55`) | Sent as `FormData` `threshold` to `POST /api/search` |
| Save to People form | `ReferenceUploader.tsx` | `Person` | `createPerson()` -> `db.create_person()` + `upsert_person_matches()` | `POST /api/people` |
| Results count pill & latency | `ResultsGrid.tsx` | `matches.length`, `total_indexed_faces`, `search_ms` | `search_faces()` timer (`time.perf_counter()`) | `POST /api/search` |
| Sort & direction buttons | `ResultsGrid.tsx` | URL `sort`, `order` | `sortedMatches` `useMemo` | Client-side sort over `matches[]` |
| Match photo cards & face boxes | `ResultsGrid.tsx` / `PhotoTimelineView.tsx` | `photo_id`, `similarity`, `bboxes`, `matched_faces` | `search_faces()` + `thumbnailUrl(photo_id)` | `GET /api/thumbnails/{id}`, `POST /api/search` |
| SelectionDock actions | `SelectionDock.tsx` | `selectedIds`, `downloadingZip` | `usePhotoActions` (`bulkSetFavorite`, `downloadPhotosZip`, `bulkDeletePhotos`) | `POST /api/photos/favorite`, `POST /api/photos/download-zip`, `POST /api/photos/bulk-delete` |
| Lightbox modal | `PhotoLightbox.tsx` | `lightboxList`, `activeMatchIndex` | `handleSelectMatch()` | `GET /api/images/{id}`, `GET /api/photos/{id}/faces` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** `sort` (`date` \| `similarity`), `order` (`desc` \| `asc`), `face_id` (optional integer).
- **URL Sync Strategy:** `FaceSearchClient` uses `router.replace(`${pathname}?${params.toString()}`, { scroll: false })` on mount (if `sort` or `order` is absent) and inside `handleSortChange`. Changing threshold, uploaded file, or selected faces keeps state in React memory only.
- **SSR & Client `getGlobalCache` Buckets:**
  - `stats:data`, `stats:inFlight`, `stats:bgRefresh` (`BoundedMap`, max `200`, TTL `3_000ms` while scanning else `3_600_000ms` (1h), stale grace `7_200_000ms` (2h)) via `statsService.ts`.
  - `api.ts` module `memoryCache` + `sessionStorage` prefix `kwikpic_cache:stats` (TTL `CACHE_TTLS.photosMs` = 1h).
- **Backend RAM Caches:**
  - `ref_cache` (`OrderedDict`, max `16` entries, keyed by SHA-256 of uploaded bytes) in `main.py` to avoid re-running SCRFD/ArcFace when sliding threshold or toggling faces on the same reference photo.
  - `db._face_records_cache` & face matrix in RAM (cleared on `db.invalidate_face_cache()`).
  - `stats_cache` (TTL `3.0s` in `main.py`).
- **`invalidateCache` Triggers:**
  - Saving a person calls `invalidateCache("people:", "people")` (`clearPeopleCache` + `invalidatePlacesCache`).
  - Favoriting calls `invalidateCache("photos:", "photos")`.
  - Bulk deleting calls `invalidateCache(undefined, "all")` and backend `_invalidate_stats_cache()` + `send2trash`.
- **PostgreSQL Materialized Views:** **None.** KwikPic has **no** PostgreSQL Materialized Views (`mvs: []`). Face search relies on base tables (`photos`, `faces`, `person_photo_matches`, `people`), the `db` RAM face-embedding matrix, and `ref_cache`.

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT** return or score photos with `photos.is_locked = TRUE` — all DB face queries must preserve `is_locked = FALSE`.
- **Do NOT** bypass `_filter_reference_faces` without keeping at least `[faces[0]]` fallback; empty low-score filtering causes false "No face detected" errors on small/profile portraits.
- **Do NOT** skip `ref_cache` SHA-256 keying — sliding the threshold on a large portrait must not re-run 1600×1600 + 2×2 tiled detection on every drag.
- **Do NOT** allow duplicate DB face IDs to satisfy two different reference faces in multi-face search (`used_faces` set guarantees 1-to-1 distinct matching).
- **Do NOT** remove the `face_id` deep-link fetch guard (`loadedFaceIdRef.current === initialFaceId`) or React StrictMode will double-POST `/api/search`.
- **Do NOT** treat `threshold < 0.25` (`settings.precompute_min_threshold`) as eligible for `person_photo_matches` — precomputed matches are not guaranteed below `0.25`.
- **Do NOT** delete offline external-drive photos during bulk delete; `POST /api/photos/bulk-delete` skips files where `storage_type == "external"` and path does not exist.
- **Do NOT** define TypeScript `interface`/`type` declarations inside `frontend/src/components/**`; keep all types in `frontend/src/types/`.

---

## 7. Extension Playbook & Source References

**Adding a new search control (e.g., folder filter on Face Search):**
1. Add the optional form field to `search_faces` in `backend/app/main.py` and filter `matches` / `candidates` by `folder_id` while keeping `is_locked = FALSE`.
2. Update `searchByFace` in `frontend/src/lib/api.ts` and types in `frontend/src/types/face-search.ts` / `components.ts`.
3. Add UI state and URL param sync in `FaceSearchClient.tsx` via `router.replace(..., { scroll: false })`.
4. Read any initial param in `FaceSearchContent` (already inside `<Suspense>`).
5. Verify:
   ```bash
   cd frontend && npx tsc --noEmit && npm run lint && bun x knip
   cd ../backend && uv run pytest -v
   ```

| File | Responsibility |
| :--- | :--- |
| `frontend/src/app/(home)/page.tsx` | Force-dynamic SSR entrypoint loading `getLibraryStats()` |
| `frontend/src/app/(home)/loading.tsx` | Route skeleton (`FaceSearchSkeleton`) |
| `frontend/src/components/FaceSearchClient.tsx` | Page state, URL sync (`sort`, `order`, `face_id`), search & selection orchestration |
| `frontend/src/components/ReferenceUploader.tsx` | Upload, RAW conversion, webcam trigger, face bbox selector, threshold slider, Save to People |
| `frontend/src/components/ResultsGrid.tsx` | Sort comparator, Timeline/Masonry/Grid views, face bbox overlay |
| `frontend/src/components/SelectionDock.tsx` | Floating bulk action bar (Select All, Favorite, Download ZIP, Delete) |
| `frontend/src/hooks/usePhotoActions.ts` | Shared favorite, ZIP download, bulk delete, and range select handlers |
| `frontend/src/lib/statsService.ts` | `React.cache` + `getGlobalCache("stats:*")` SSR/client stats fetcher |
| `frontend/src/lib/api.ts` | `searchByFace`, `convertToBrowserImage`, `createPerson`, `downloadPhotosZip`, `bulkDeletePhotos` |
| `frontend/src/types/face-search.ts` | `SearchResponse`, `SearchMatch`, `ReferenceFace`, `LibraryStats` |
| `frontend/src/types/components.ts` | `FaceSearchClientProps`, `ReferenceUploaderProps`, `ResultsGridProps`, `SortField`, `SortOrder` |
| `backend/app/main.py` | `POST /api/search`, `POST /api/preview`, `GET /api/faces/{face_id}/crop`, `POST /api/people`, `POST /api/photos/download-zip`, `POST /api/photos/bulk-delete` |
| `backend/app/services/face_engine.py` | InsightFace `antelopev2` detection (1600 + 640 coarse + 2×2 tiles), IoU dedup, cosine similarity |
| `backend/app/db.py` | `load_all_face_records`, `find_matching_saved_person`, `get_person_timeline`, `get_person_face_hits` |
