# Page: Favorites (`/favorites`)

## 1. Route, Entrypoint & Implemented Features

- **Route:** `/favorites`
- **Page File:** `frontend/src/app/favorites/page.tsx` (`export const dynamic = "force-dynamic"`)
- **Loading Skeleton:** `frontend/src/app/favorites/loading.tsx` -> `<GallerySkeleton />` (also `<Suspense fallback={<GallerySkeleton />}>`)
- **Owning Feature Doc:** [`project-brain/features/gallery-and-semantic-search/README.md`](../features/gallery-and-semantic-search/README.md)
- **URL Search Params:**

| Param | Allowed Values | Default | SSR Read? | Writer |
| :--- | :--- | :--- | :--- | :--- |
| `order` | `desc` \| `asc` | `desc` | Yes | `router.replace` on mount if invalid & on `handleToggleOrder` |
| `sort` | `date` \| `size` | `date` | Yes | `router.replace` on mount if invalid & on `handleSortByChange` |
| `folder` | Positive integer (`/^\d+$/`) | `null` | Yes | `router.replace` via `handleFolderChange` |
| `storage` | `internal` \| `external` | `null` | Yes | `router.replace` via `handleStorageChange` |

*(Semantic search query param `q` is intentionally ignored in `favorites` mode.)*

- **Implemented Features:**
  - Dedicated starred-photos view reusing `SyncedPhotosView` with `mode="favorites"` and `favoritesOnly: true`.
  - Infinite scroll pagination (`PAGE_SIZE = 200`, `IntersectionObserver` with `400px` rootMargin + manual "Load more" button).
  - Storage filter (**All** / **Internal** / **External**), searchable **All Folders** dropdown (shown when `syncedFolders.length > 1`), Sort By (**Date** / **Size**), and direction toggle (**Newest ↓** / **Oldest ↑** / **Largest ↓** / **Smallest ↑**).
  - Date-grouped timeline view (`PhotoTimelineView`) when `sortBy === "date"`; flat grid when `sortBy === "size"`.
  - **Optimistic removal on unfavorite:** clicking a star or bulk-unfavoriting immediately removes the photo(s) from the list, decrements `total`, clears `sessionCacheRef`, and calls `PATCH /api/photos/{photo_id}/favorite` or `POST /api/photos/favorite`.
  - `SelectionDock` configured with `isFavoritesMode={true}` (exposes Select All, Bulk Unfavorite, Add to Album, Open in Studio up to 40 IDs, Download ZIP via `POST /api/photos/download-zip`, Delete to Trash via `POST /api/photos/bulk-delete`).
  - Empty state with Star icon and **Browse Gallery** link (`/photos`).
  - Full-screen `PhotoLightbox` (`showSimilarity={false}`) and `ConfirmDeleteModal`.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
sequenceDiagram
    participant U as Browser (/favorites)
    participant SSR as app/favorites/page.tsx
    participant PS as lib/photosService.ts
    participant SS as lib/statsService.ts
    participant API as FastAPI main.py
    participant DB as PostgreSQL (photos)

    U->>SSR: GET /favorites?sort=date&order=desc
    par Parallel SSR fetches
        SSR->>SS: getLibraryStats()
        SSR->>PS: getPhotosPage({ limit: 200, offset: 0, favoritesOnly: true })
    end
    PS->>API: GET /api/photos?favorites_only=true&limit=200&offset=0&order=desc&sort=date
    API->>DB: list_photos(favorites_only=True) [uses partial index idx_photos_is_favorite]
    DB-->>API: { photos, total, limit, offset, has_more }
    API-->>PS: AllPhotosResponse
    SSR-->>U: SyncedPhotosView(mode="favorites", initialStats, initialPhotosData)

    Note over U,DB: Optimistic unfavorite
    U->>U: Star click -> remove from photos[] + decrement total + clear sessionCacheRef
    U->>API: PATCH /api/photos/{photo_id}/favorite { is_favorite: false }
    API->>DB: set_photo_favorite(photo_id, False)
    U->>U: invalidateCache("photos:", "photos") -> POST /api/cache/invalidate
```

---

## 3. Function-by-Function Deep Walkthroughs

### `FavoritesPage({ searchParams })` (`frontend/src/app/favorites/page.tsx`)
- **Source & Signature:** `export default async function FavoritesPage({ searchParams }): Promise<JSX.Element>`
- **Input Variables:** `order` (`"desc"` default), `sort` (`"date"` default), `folder` (numeric regex -> `folderId`), `storage` (`"internal"` \| `"external"` \| `null`).
- **Step-by-Step Logic:** Calls `Promise.all([getLibraryStats().catch(() => null), getPhotosPage({ limit: 200, offset: 0, order, sort, folderId, favoritesOnly: true, storageType }).catch(() => null)])`. Renders `<Suspense fallback={<GallerySkeleton />}>` wrapping `<SyncedPhotosView mode="favorites" ... />`.

### `db.list_photos(..., favorites_only=True)` (`backend/app/db.py`)
- **SQL Predicates:** `is_locked = FALSE AND is_favorite = TRUE` (accelerated by partial index `idx_photos_is_favorite` defined `ON photos(is_favorite) WHERE is_favorite = TRUE`), plus optional `folder_id = %s` and `storage_type = %s`.
- **Sorting:**
  - `sort_by == "date"`: `ORDER BY taken_at <ASC|DESC> NULLS LAST, id <ASC|DESC>`
  - `sort_by == "size"`: `ORDER BY COALESCE(file_size, 0) <ASC|DESC>, id <ASC|DESC>`
- **Total Count:** Window function `COUNT(*) OVER()::INTEGER AS total_count` avoids a separate count query on non-empty pages.

### `usePhotoActions` with `removeOnUnfavorite: true` (`frontend/src/hooks/usePhotoActions.ts`)
- **Single Unfavorite (`handleToggleFavorite`):**
  1. When `removeOnUnfavorite && !nextFav`, filters out `photoId` immediately and invokes `onUnfavoriteCountChange(-1)` (which clears `sessionCacheRef` and decrements `total`).
  2. Sends `PATCH /api/photos/{photo_id}/favorite` with `{ is_favorite: false }`.
  3. On API success, `api.ts` runs `invalidateCache("photos:", "photos")`, clearing client and SSR caches across photos, albums, best shots, culling, explore, insights, memories, places, utilities, and studio.
- **Bulk Unfavorite (`handleBulkFavorite`):**
  1. Same optimistic removal across `idSet`, invokes `onUnfavoriteCountChange(-ids.length)`.
  2. Sends `POST /api/photos/favorite` with `{ photo_ids, is_favorite: false }` and clears `selectedIds`.

### `set_photo_favorite` / `bulk_set_photo_favorite` (`backend/app/main.py`)
- **`PATCH /api/photos/{photo_id}/favorite`:** Calls `db.set_photo_favorite(photo_id, req.is_favorite)`; returns `404` if missing.
- **`POST /api/photos/favorite`:** Deduplicates `req.photo_ids` preserving order (`400` if empty), calls `db.set_photos_favorite(ids, req.is_favorite)`, returns `{ updated, is_favorite }`.

---

## 4. UI-to-Code Lineage Matrix

| UI Element / Control | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Heading & count subtitle | `SyncedPhotosView.tsx` | `total`, `sortBy`, `sortOrder` | `list_photos(favorites_only=True)` | `GET /api/photos?favorites_only=true` |
| Storage filter group | `SyncedPhotosView.tsx` | URL `storage` | `list_photos()` | `photos.storage_type` |
| Folder filter dropdown | `SyncedPhotosView.tsx` | `stats.synced_folders[]` | `getFolderLabel()` (`/[/\\]/`) | `GET /api/stats` |
| Sort by Date / Size & direction | `SyncedPhotosView.tsx` | URL `sort`, `order` | `list_photos()` `ORDER BY` | `photos.taken_at` / `photos.file_size` |
| Timeline photo grid | `PhotoTimelineView.tsx` | `photos[]` | `list_photos()` | `GET /api/thumbnails/{id}` |
| Star unfavorite toggle | `PhotoTimelineView.tsx` | `is_favorite` | `handleToggleFavorite()` (`removeOnUnfavorite: true`) | `PATCH /api/photos/{id}/favorite` |
| SelectionDock (`isFavoritesMode`) | `SelectionDock.tsx` | `selectedIds` | `usePhotoActions` | `POST /api/photos/favorite`, `/download-zip`, `/bulk-delete` |
| Empty state CTA | `SyncedPhotosView.tsx` | `photos.length === 0` | Conditional render | Links to `/photos` |
| Lightbox | `PhotoLightbox.tsx` | `lightboxIndex` | `onDeletePhoto` decrements `total` | `GET /api/images/{id}` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** `order`, `sort`, `folder`, `storage` (all synced via `router.replace(..., { scroll: false })`).
- **In-Component Cache:** `sessionCacheRef` keyed by `favorites:sortBy:sortOrder:folder:storage::precision` (cleared immediately on unfavorite or delete).
- **`getGlobalCache` Buckets:**
  - `photos:data` / `photos:inFlight` (`BoundedMap`, max `300`, TTL `CACHE_TTLS.photosMs` = 1h), cache key includes `_fav_` vs `_all_` segment (`buildPhotosCacheKey`).
  - `stats:data` / `stats:inFlight` / `stats:bgRefresh` (max `200`, TTL `3s` scanning / `1h` idle, stale grace `2h`).
  - `api.ts` `memoryCache` + `sessionStorage` prefix `kwikpic_cache:photos:*`.
- **Backend RAM Caches:** `stats_cache` (TTL `3.0s`). Favorites queries hit PostgreSQL directly using partial index `idx_photos_is_favorite`.
- **`invalidateCache` Triggers:**
  - `togglePhotoFavorite` / `bulkSetFavorite` -> `invalidateCache("photos:", "photos")` (clears client + SSR photo/feature caches because favorites affect Best Shots boost, Semantic Search boost `+0.0018`, Smart Albums, and Insights).
  - `bulkDeletePhotos` -> `invalidateCache(undefined, "all")`.
- **PostgreSQL Materialized Views:** **None.** KwikPic has **no** PostgreSQL Materialized Views (`mvs: []`). Partial index `idx_photos_is_favorite` (`WHERE is_favorite = TRUE`) serves fast favorites lookups.

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT** show the semantic search bar on `/favorites` — it is explicitly gated behind `!isFavorites` in `SyncedPhotosView.tsx`.
- **Do NOT** forget to clear `sessionCacheRef` when unfavoriting on `/favorites` (`onUnfavoriteCountChange`), or navigating away and back will briefly show removed photos.
- **Do NOT** drop `favoritesOnly` from `buildPhotosCacheKey` in `photosService.ts` — it prevents `/photos` and `/favorites` from colliding in `photos:data`.
- **Do NOT** bypass `photos.is_locked = FALSE` in `list_photos`.
- **Do NOT** remove `invalidateCache("photos:", "photos")` from favorite mutations — `/best-shots`, `/explore`, `/insights`, `/albums`, and semantic ranking all depend on `is_favorite`.

---

## 7. Extension Playbook & Source References

**Adding a Favorites-only filter (e.g., `has_faces` or camera filter):**
1. Add parameter support in `db.list_photos` (`backend/app/db.py`) and `GET /api/photos` (`backend/app/main.py`).
2. Add the field to `PhotoQueryParams` (`frontend/src/types/cache.ts`) and include it in `buildPhotosCacheKey` (`frontend/src/lib/photosService.ts`).
3. Parse the param in `frontend/src/app/favorites/page.tsx` and sync via `router.replace` in `SyncedPhotosView.tsx`.
4. Verify:
   ```bash
   cd frontend && npx tsc --noEmit && npm run lint && bun x knip
   cd ../backend && uv run pytest -v
   ```

| File | Responsibility |
| :--- | :--- |
| `frontend/src/app/favorites/page.tsx` | SSR entrypoint (`favoritesOnly: true`) |
| `frontend/src/app/favorites/loading.tsx` | Route skeleton (`GallerySkeleton`) |
| `frontend/src/components/SyncedPhotosView.tsx` | Shared gallery view in `mode="favorites"` |
| `frontend/src/hooks/usePhotoActions.ts` | Optimistic `removeOnUnfavorite`, bulk favorite, ZIP, delete |
| `frontend/src/lib/photosService.ts` | `getPhotosPage` (`photos:data` cache, `_fav_` key segment, 1h TTL) |
| `frontend/src/lib/api.ts` | `togglePhotoFavorite`, `bulkSetFavorite`, `downloadPhotosZip`, `bulkDeletePhotos` |
| `backend/app/main.py` | `GET /api/photos`, `PATCH /api/photos/{photo_id}/favorite`, `POST /api/photos/favorite` |
| `backend/app/db.py` | `list_photos`, `set_photo_favorite`, `set_photos_favorite`, `idx_photos_is_favorite` |
