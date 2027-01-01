# Page: Photos Gallery (`/photos`)

## 1. Route, Entrypoint & Implemented Features

- **Route:** `/photos`
- **Page File:** `frontend/src/app/photos/page.tsx` (`export const dynamic = "force-dynamic"`)
- **Loading Skeleton:** `frontend/src/app/photos/loading.tsx` -> `<GallerySkeleton />` (also `<Suspense fallback={<GallerySkeleton />}>`)
- **Owning Feature Doc:** [`project-brain/features/gallery-and-semantic-search/README.md`](../features/gallery-and-semantic-search/README.md)
- **URL Search Params:**

| Param | Allowed Values | Default | SSR Read? | Writer |
| :--- | :--- | :--- | :--- | :--- |
| `order` | `desc` \| `asc` | `desc` | Yes | `router.replace` on mount if invalid & on `handleToggleOrder` |
| `sort` | `date` \| `size` | `date` | Yes | `router.replace` on mount if invalid & on `handleSortByChange` |
| `folder` | Positive integer (`/^\d+$/`) | `null` | Yes | `router.replace` via `handleFolderChange` |
| `storage` | `internal` \| `external` | `null` | Yes | `router.replace` via `handleStorageChange` |
| `q` | String (`>=3` chars activates search) | `""` | No (client reads `searchParams.get("q")`) | `window.history.replaceState` after 350ms debounce |

- **Implemented Features:**
  - Chronological or file-size sorted full-library photo gallery (`SyncedPhotosView` with `mode="gallery"`), paginated at `PAGE_SIZE = 200` with `IntersectionObserver` infinite scroll (`rootMargin: "400px"`) and manual "Load more" button.
  - Natural-language **hybrid semantic + OCR/FTS search bar** (`Cmd/Ctrl+K` focus shortcut, 350ms debounce, min 3 chars) with **Strict** (`min_score=0.25`), **Balanced** (`undefined` = adaptive z-score cutoff), and **Broad** (`min_score=0.19`) precision toggles.
  - Parsed filter chips rendered above results (`Person:`, `Date:`, `Camera:`, `Scene:`).
  - Empty-index CTA button **Build Search Index Now** triggering `POST /api/search/semantic/backfill` when `embedded_photos === 0` (progress viewed in `/library`; status/cancel endpoints are `GET /api/search/semantic/status` and `POST /api/search/semantic/cancel`).
  - Storage scope pill group (**All** / **Internal** / **External**), searchable **All Folders** dropdown (shown when `syncedFolders.length > 1`; search input appears when `> 6` folders), Sort By (**Date** / **Size**), and direction toggle (**Newest ↓** / **Oldest ↑** / **Largest ↓** / **Smallest ↑**).
  - Timeline grouping by date (`PhotoTimelineView`) — disabled when sorting by size or when semantic/hybrid ranking is active (kept on pure metadata-only queries).
  - Similarity badge overlay shown during semantic/hybrid searches (`appliedFilters?.mode !== "metadata"`).
  - Selection dock with **Select All**, **Favorite / Unfavorite**, **Add to Album** (`AddToAlbumModal`), **Open in Studio** (`/studio?ids=...` capped at 40 IDs), **Export Copies** (`ExportCopiesModal` -> `POST /api/photos/export/preview` & `POST /api/photos/export`), **Download ZIP** (`POST /api/photos/download-zip`), and **Delete** (`POST /api/photos/bulk-delete` using `send2trash`, safely skipping offline external files).
  - Full-screen `PhotoLightbox` with delete callback syncing list state and session cache.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
    URL["URL (?order, ?sort, ?folder, ?storage, ?q)"] --> SSR["photos/page.tsx (Promise.all)"]
    SSR --> SS["statsService.getLibraryStats()"]
    SSR --> PS["photosService.getPhotosPage(limit=200)"]
    SS --> API1["GET /api/stats"]
    PS --> API2["GET /api/photos"]
    API2 --> DB1["db.list_photos() (is_locked=FALSE)"]
    SSR --> UI["SyncedPhotosView (mode='gallery')"]

    UI -->|q >= 3 chars (debounced 350ms)| SEM["GET /api/search/semantic"]
    SEM --> QP["query_parser.parse_search_query()"]
    QP -->|visual_query empty| SQLP["db.get_photos_by_hybrid_filters()"]
    QP -->|visual_query present| PAR["Parallel: OCR/FTS GIN + Precentered CLIP"]
    PAR --> CLIP["semantic_ranker: 2-template ensemble + mean-center + z=2.2 cutoff"]
    PAR --> FTS["db.get_ocr_and_filename_matches() (idx_photo_ocr_fts)"]
    CLIP --> RRF["semantic_ranker.fuse_hybrid_scores() (RRF k=60)"]
    FTS --> RRF
    RRF --> DB2["db.get_photos_by_ids_with_scores()"]
    DB2 --> UI
```

---

## 3. Function-by-Function Deep Walkthroughs

### `AllPhotosPage({ searchParams })` (`frontend/src/app/photos/page.tsx`)
- **Inputs:** `order` (`"asc"` \| `"desc"`), `sort` (`"date"` \| `"size"`), `folder` (digits -> `folderId`), `storage` (`"internal"` \| `"external"`).
- **Logic:** Executes `Promise.all([getLibraryStats().catch(() => null), getPhotosPage({ limit: 200, offset: 0, order, sort, folderId, favoritesOnly: false, storageType }).catch(() => null)])` in parallel and wraps `<SyncedPhotosView mode="gallery" />` in `<Suspense fallback={<GallerySkeleton />}>`.
- **Output:** Hydrated `initialStats` and `initialPhotosData` (first 200 photos).

### `parse_search_query(raw_query, known_people, known_folders, now)` (`backend/app/services/query_parser.py`)
- **Input Variables:**

| Variable | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `raw_query` | `str` | required | User query string (3–300 chars) |
| `known_people` | `list[dict]` | required | Saved people rows (`id`, `name`), sorted longest-name-first |
| `known_folders` | `list[dict] \| None` | `None` | Synced folders (`id`, `name`), sorted longest-first; skips `<3` chars or path separators |
| `now` | `datetime \| None` | UTC now | Reference timestamp for relative dates |

- **Step-by-Step Extraction Precedence:**
  1. Detects `wants_utility` if any token intersects `_UTILITY_KEYWORDS` (`screenshot`, `document`, `receipt`, `invoice`, `whatsapp`, `blurry`, `pdf`, `aadhaar`, `pan`, etc.).
  2. Extracts saved people names (longest-first word-boundary regex) -> `person_ids`, `person_names`.
  3. Extracts synced folder names (longest-first) -> `folder_ids`, `folder_names`.
  4. Extracts favorite keywords (`favorites`, `favourites`, `starred`) -> `favorites_only = True`.
  5. Extracts dates: relative (`this year`, `last year`, `this month`, `last month`) -> `Month Year` / `Year Month` -> standalone `20xx` year -> standalone month (`month_only`).
  6. Extracts time-of-day hour ranges: `early morning` `(5,8)`, `morning` `(5,11)`, `afternoon` `(12,16)`, `evening` `(17,20)`, `midnight` `(23,2)`, `night` `(20,5)`.
  7. Extracts camera keyword (`iphone`, `canon`, `sony`, `nikon`, `fujifilm`, `fuji`, `pixel`, `samsung`, `gopro`, `dji`, `leica`, `panasonic`).
  8. Strips filler connectors to build residual `visual_query` and detects adjacent `<color> <noun>` / `<noun> <color>` pairs for contrastive reranking (`color_pairs`).
- **Mode Property:** `"hybrid"` (structured filters + `visual_query`), `"metadata"` (structured filters only -> pure SQL pagination), or `"semantic"` (`visual_query` only).

### `encode_prompt_ensemble(clip_engine, visual_text)` (`backend/app/services/semantic_ranker.py`)
- **Logic:** Checks thread-safe LRU `OrderedDict` cache (`_PROMPT_CACHE_MAX = 128`, keyed by `(id(clip_engine), cleaned.lower())`).
- **Formula:**
  - If `len(words) <= 5` and not starting with `"a photo"`:
    $$\vec{q} = \mathrm{L2}\big(0.45 \cdot E(\text{raw}) + 0.55 \cdot E(\text{"a photo of "} + \text{raw})\big)$$
  - Otherwise: $\vec{q} = \mathrm{L2}(E(\text{raw}))$.

### `compute_centered_scores` & `db.load_all_photo_embeddings_precentered` (`semantic_ranker.py`, `db.py`)
- **Hubness Suppression Formula ($\alpha = 0.25$):**
  - Precomputed once at RAM load time in `db.load_all_photo_embeddings_with_mean()`:
    $$\vec{c}_i = \mathrm{L2}\big(\vec{v}_i - 0.25 \cdot \hat{\mu}\big)$$
    stored as `float16` (`_clip_centered_matrix_cache`) alongside raw L2-normalized `float16` (`_clip_matrix_cache`) so query scoring is a single matrix multiplication.
- **Multi-term Blending (`main.py` `_score_query`):** For 2–6 non-stopword terms:
  $$s_{\text{base}} = 0.55 \cdot s_{\text{full}} + 0.25 \cdot \overline{s_{\text{terms}}} + 0.20 \cdot \min(s_{\text{terms}})$$
  (computed identically on precentered matrix for ranking and raw matrix for display similarity).
- **Contrastive Color Reranking:** For each `(color, obj)` pair in `parsed.color_pairs`:
  - `pos_s = matrix @ E("a photo of a {color} {obj}")`
  - `neg_max = max(matrix @ E("a photo of a {alt} {obj}"))` across `_COLOR_COMPETITORS[color]`
  - Applies soft mask `(pos_s + 0.002) >= neg_max` (kept only if intersection is non-empty) and adds `0.30 * (pos_s - neg_max)` to both `base_scores` and `display_scores`.

### `compute_adaptive_cutoff(scores, valid_mask, base_floor, explicit_min)` (`backend/app/services/semantic_ranker.py`)
- **Formula & Thresholds:**
  - If user picked **Strict** (`0.25`) or **Broad** (`0.19`): returns `explicit_min` verbatim.
  - Else (`Balanced`): computes `top = max(valid)` and `gap_cutoff = max(base_floor, top - 0.045)` (`base_floor = settings.clip_default_threshold = 0.18`).
  - If `valid.size < 10`: returns `gap_cutoff`.
  - Otherwise computes `z_cutoff = mean + 2.2 * std` and returns:
    $$\tau = \max\big(\text{base\_floor},\ \min(\text{top},\ \max(z_{\text{cutoff}},\ \text{gap\_cutoff}))\big)$$

### `fuse_hybrid_scores(semantic_ranked, text_matches, rerank_meta, wants_utility)` (`backend/app/services/semantic_ranker.py`)
- **RRF Constants:** `_RRF_K = 60.0`, `_SEMANTIC_RRF_WEIGHT = 1.0`, `_TEXT_RRF_WEIGHT = 1.35`.
- **Formula (1-indexed rank $r$):**
  - Semantic contribution: $\frac{1.0}{60 + r} + 0.015 \cdot \max(0, \text{score}_{\text{display}})$
  - Text/OCR contribution: $\frac{1.35}{60 + r} + \text{bonuses}$, where:
    - `fts_hit` or `ocr_ilike`: `+0.004`
    - `filename_hit`: `+0.003`
    - `folder_hit`: `+0.0015`
  - Rerank quality adjustments (unless `wants_utility` is `True`):
    - `utility_category` in `{"screenshot", "document", "whatsapp"}`: **`-0.0045`**
    - `overall_blur_score < 50.0`: **`-0.0030`**
  - Favorite boost (always applied): `is_favorite == True`: **`+0.0018`**
- **Match Source Tag:** `"hybrid"` (both semantic & text), `"semantic"`, `"ocr"`, `"filename"`, or `"folder"`.
- **Worked Example:** A photo ranked #1 in CLIP (display sim `0.28`) and #2 in OCR FTS, favorited and sharp:
  - Semantic: `1.0 / 61 + 0.015 * 0.28 = 0.016393 + 0.0042 = 0.020593`
  - Text: `1.35 / 62 + 0.004 = 0.021774 + 0.004 = 0.025774`
  - Favorite boost: `+0.0018`
  - Total fused score: **`0.048167`** (`match_source = "hybrid"`).

### `list_photos(...)` (`backend/app/db.py`, `GET /api/photos`)
- Filters `is_locked = FALSE`, optional `folder_id`, `favorites_only`, `storage_type`.
- Orders by `COALESCE(file_size, 0) <dir>, id <dir>` (`sort="size"`) or `taken_at <dir> NULLS LAST, id <dir>` (`sort="date"`).
- Uses `COUNT(*) OVER()::INTEGER AS total_count` in a single query; falls back to separate `COUNT(*)` only when `rows` is empty and `offset > 0`.

### `download_photos_zip` & `bulk_delete_photos` (`backend/app/main.py`)
- **`POST /api/photos/download-zip`:** Streams a `ZIP_STORED` archive from a temp file (deleted via `BackgroundTasks`). Deduplicates filenames (`stem_2.ext`). If an external original is offline, falls back to converting `previews/{id}.webp` to JPEG quality `92` and sets header `X-KwikPic-Offline-Previews`.
- **`POST /api/photos/bulk-delete`:** Skips photos where `storage_type == "external"` and path is missing (`skipped_offline_count`). Sends remaining originals to OS Trash via `send2trash`, removes thumbnail/preview files, deletes DB rows, and calls `_invalidate_stats_cache()`.

---

## 4. UI-to-Code Lineage Matrix

| UI Element / Control | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Subtitle count & mode label | `SyncedPhotosView.tsx` | `total`, `sortBy`, `sortOrder`, `activeQuery` | `list_photos()` / `semantic_search()` | `GET /api/photos` or `GET /api/search/semantic` |
| Storage filter (`All`/`Internal`/`External`) | `SyncedPhotosView.tsx` | URL `storage` | `list_photos()` / `_build_hybrid_where()` | `photos.storage_type` |
| Folder dropdown & counts | `SyncedPhotosView.tsx` | `stats.synced_folders[]` | `getFolderLabel()` (splits on `/[/\\]/`) | `GET /api/stats` (`synced_folders`) |
| Search bar & precision pills | `SyncedPhotosView.tsx` | `q`, `min_score` (`0.25` / auto / `0.19`) | `parse_search_query()` + `compute_adaptive_cutoff()` | `GET /api/search/semantic` |
| Parsed filter chips | `SyncedPhotosView.tsx` | `applied_filters` (`people`, `date_label`, `camera`, `visual_query`) | `parse_search_query()` | `GET /api/search/semantic` |
| Build Search Index Now CTA | `SyncedPhotosView.tsx` | `embedded_photos === 0` | `startSemanticBackfill()` -> `clip_backfill.start()` | `POST /api/search/semantic/backfill` |
| Timeline/grid photo cards | `PhotoTimelineView.tsx` | `photos[]` (`photo_id`, `taken_at`, `similarity`, `is_favorite`) | `list_photos()` / `fuse_hybrid_scores()` | `GET /api/thumbnails/{id}` |
| SelectionDock bulk actions | `SelectionDock.tsx` | `selectedIds` | `usePhotoActions` | `POST /api/photos/favorite`, `/download-zip`, `/bulk-delete` |
| Studio launcher | `SelectionDock.tsx` | `Array.from(selectedIds).slice(0, 40)` | `router.push('/studio?ids=...')` | Navigates to `/studio` |
| Lightbox | `PhotoLightbox.tsx` | `lightboxIndex` | `handleDeletePhoto` updates state & clears `sessionCacheRef` | `GET /api/images/{id}` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** `order`, `sort`, `folder`, `storage` (synced via `router.replace(..., { scroll: false })`), and `q` (synced via `window.history.replaceState` after 350ms debounce to avoid SSR round-trips).
- **In-Component Session Cache:** `sessionCacheRef` (`Map<string, AllPhotosResponse>`) keyed by `mode:sortBy:sortOrder:folder:storage:queryLower:precision` (note initial SSR seed key omits `:precision` so non-search initial loads hit immediately).
- **`getGlobalCache` Buckets:**
  - `photos:data`, `photos:inFlight` (`BoundedMap`, max `300`, TTL `CACHE_TTLS.photosMs` = `3_600_000ms` / 1h) in `photosService.ts`.
  - `stats:data`, `stats:inFlight`, `stats:bgRefresh` (max `200`, TTL `3_000ms` scanning / `1h` idle, stale grace `2h`) in `statsService.ts`.
  - `api.ts` `memoryCache` + `sessionStorage` prefix `kwikpic_cache:photos:*` and `kwikpic_cache:stats`.
- **Backend RAM Caches:**
  - `db._clip_photo_ids_cache`, `_clip_matrix_cache` (`float16`), `_clip_centered_matrix_cache` (`float16`, `alpha=0.25`), `_clip_mean_vec_cache` (`float32`), cleared by `db.invalidate_clip_cache()`.
  - `semantic_ranker._prompt_cache` (`OrderedDict`, max `128`).
  - `stats_cache` (TTL `3.0s`).
- **`invalidateCache` Triggers:** Favorite toggles call `invalidateCache("photos:", "photos")` (clears photos, albums, best shots, culling, explore, insights, memories, places, utilities, studio caches); bulk delete calls `invalidateCache(undefined, "all")`.
- **PostgreSQL Materialized Views:** **None.** KwikPic has **no** PostgreSQL Materialized Views (`mvs: []`). OCR full-text lookup uses a standard PostgreSQL GIN index `idx_photo_ocr_fts` on `to_tsvector('english', extracted_text)`.

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT** change the bulk ZIP route — the live endpoint is `POST /api/photos/download-zip`.
- **Do NOT** invent separate CLIP backfill prefixes — the live routes are `GET /api/search/semantic/status`, `POST /api/search/semantic/backfill`, and `POST /api/search/semantic/cancel`.
- **Do NOT** drop `photos.is_locked = FALSE` from `list_photos`, `_build_hybrid_where`, `get_ocr_and_filename_matches`, or `get_rerank_metadata`.
- **Do NOT** apply clutter (`-0.0045`) or blur (`-0.0030`) penalties when `parsed.wants_utility` is `True` (explicit queries like `"receipt"` or `"blurry"` must surface those photos).
- **Do NOT** strip punctuation from `text_search_query` when no structured filters were extracted — raw query preserves invoice codes (`INV-94821`) and filenames (`IMG_4821`).
- **Do NOT** group by date when `sortBy === "size"` or when semantic ranking is active (`appliedFilters?.mode !== "metadata"`), as grouping destroys relevance ordering.
- **Do NOT** hardcode `/` for folder display labels — `getFolderLabel` strips/splits with `/[/\\]/` for Windows compatibility.
- **Do NOT** delete offline external photos during bulk delete; `send2trash` runs only on reachable files.

---

## 7. Extension Playbook & Source References

**Adding a new structured filter keyword to semantic search (e.g., `"video"` or `"portrait"`):**
1. Add extraction rule to `parse_search_query` in `backend/app/services/query_parser.py` and expose the field in `ParsedSearchQuery` and `applied_filters` in `backend/app/main.py`.
2. Add the SQL predicate in `db._build_hybrid_where` (`backend/app/db.py`), keeping `p.is_locked = FALSE`.
3. Render the corresponding chip inside `SyncedPhotosView.tsx`.
4. Add unit tests in `backend/tests/` for parser extraction and hybrid query filtering.
5. Verify:
   ```bash
   cd frontend && npx tsc --noEmit && npm run lint && bun x knip
   cd ../backend && uv run pytest -v
   ```

| File | Responsibility |
| :--- | :--- |
| `frontend/src/app/photos/page.tsx` | SSR entrypoint calling `getLibraryStats` + `getPhotosPage` (`favoritesOnly: false`) |
| `frontend/src/app/photos/loading.tsx` | Route skeleton (`GallerySkeleton`) |
| `frontend/src/components/SyncedPhotosView.tsx` | Shared Gallery/Favorites UI, hybrid search bar, filters, infinite scroll, selection dock |
| `frontend/src/components/PhotoTimelineView.tsx` | Date-grouped justified grid & flat ranked grid |
| `frontend/src/hooks/usePhotoActions.ts` | Favorite, ZIP download, bulk delete, range selection |
| `frontend/src/lib/photosService.ts` | `React.cache` + `getGlobalCache("photos:*")` (`maxSize=300`, 1h TTL) |
| `frontend/src/lib/api.ts` | `fetchAllPhotos`, `searchPhotosSemantic`, `startSemanticBackfill`, `downloadPhotosZip`, `bulkDeletePhotos` |
| `backend/app/main.py` | `GET /api/photos`, `POST /api/photos/download-zip`, `/bulk-delete`, `GET /api/search/semantic`, `/status`, `/backfill`, `/cancel` |
| `backend/app/services/query_parser.py` | Natural-language extraction (people, folders, dates, time-of-day, camera, favorites, colors, utility intent) |
| `backend/app/services/semantic_ranker.py` | 2-template ensemble (LRU 128), mean-centering helper, adaptive cutoff, RRF fusion & quality rerank |
| `backend/app/services/clip_engine.py` | Local ONNX Runtime (`CoreMLExecutionProvider` + CPU) CLIP encoder (`Xenova/clip-vit-base-patch32`) |
| `backend/app/services/clip_backfill.py` | Background async CLIP embedding generator (batch size `100`, cache flush every `20`) |
| `backend/app/db.py` | `list_photos`, `load_all_photo_embeddings_precentered`, `get_ocr_and_filename_matches`, `get_rerank_metadata` |
