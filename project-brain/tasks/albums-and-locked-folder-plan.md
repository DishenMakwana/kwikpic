# Implementation Plan: Custom Albums & Locked / Hidden Folder

> **Target Codebase:** KwikPic (`backend/` FastAPI + PostgreSQL `kwikpic` schema, `frontend/` Next.js 16.5 App Router)  
> **Scope:** Feature A (**Custom Albums** at `/albums` & `/albums/[id]`) + Feature B (**Locked / Hidden Folder** at `/locked`)

---

## Part A: Custom Albums (`/albums`, `/albums/[id]`)

### 1. Database Schema (`backend/app/db.py`)
Inside `Database.init_schema()`, create `albums` and `album_photos`:

```sql
CREATE TABLE IF NOT EXISTS albums (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cover_photo_id INTEGER REFERENCES photos(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS album_photos (
  album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
  photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (album_id, photo_id)
);

CREATE INDEX IF NOT EXISTS idx_album_photos_album_sort
  ON album_photos (album_id, sort_order, added_at DESC);
```

### 2. Backend Database Methods (`backend/app/db.py`)
Add to `Database`:
- `list_albums() -> list[dict]`: Returns all albums ordered by `updated_at DESC`, computing `photo_count` (excluding `is_locked = TRUE`) and falling back `cover_photo_id` to the first non-locked photo in the album if `albums.cover_photo_id IS NULL`.
- `create_album(title: str, description: str = "", photo_ids: list[int] | None = None) -> dict`: Inserts into `albums`, optionally bulk-inserts `album_photos` (skipping locked photos), sets `cover_photo_id` to the first added photo if provided, and returns the created album.
- `get_album(album_id: int) -> dict | None`: Returns album metadata + ordered `photos` array (matching `PhotoTimelineMatch` shape: `photo_id`, `filename`, `path`, `taken_at`, `is_favorite`, `width`, `height`, `storage_type`, etc., filtering `p.is_locked = FALSE`).
- `update_album(album_id: int, title: str | None, description: str | None, cover_photo_id: int | None) -> dict | None`: Updates fields and `updated_at = NOW()`.
- `delete_album(album_id: int) -> bool`: Deletes the album row (`album_photos` cascades; `photos` rows and files on disk are untouched).
- `add_photos_to_album(album_id: int, photo_ids: list[int]) -> int`: `INSERT INTO album_photos ... ON CONFLICT DO NOTHING` (excluding `is_locked = TRUE`), updates `albums.updated_at = NOW()`, and auto-sets `cover_photo_id` if currently `NULL`.
- `remove_photos_from_album(album_id: int, photo_ids: list[int]) -> int`: Deletes matching `(album_id, photo_id)` rows and updates `albums.updated_at = NOW()`.

### 3. Backend FastAPI Endpoints (`backend/app/main.py`)
Define Pydantic request models (`CreateAlbumRequest`, `UpdateAlbumRequest`, `BulkPhotoIdsRequest`):
- `GET /api/albums` → `{ albums: [...] }`
- `POST /api/albums` → creates album, returns `{ album }`
- `GET /api/albums/{album_id}` → returns `{ album, photos }` (`404` if not found)
- `PATCH /api/albums/{album_id}` → updates title/description/cover
- `DELETE /api/albums/{album_id}` → deletes album container only
- `POST /api/albums/{album_id}/photos` → adds `photo_ids` to album, returns `{ added, photo_count }`
- `DELETE /api/albums/{album_id}/photos` → removes `photo_ids` from album, returns `{ removed, photo_count }`
- `GET /api/albums/{album_id}/download` → streams a `.zip` archive of all photos in the album (reusing the existing `_build_zip_file` helper pattern used by `download_photos_zip`).

### 4. Frontend Types, API & Routes
- **`frontend/src/types/face-search.ts`**:
  - Add `AlbumSummary` (`id`, `title`, `description`, `cover_photo_id`, `photo_count`, `created_at`, `updated_at`) and `AlbumDetailResponse` (`album: AlbumSummary`, `photos: FaceMatchItem[]`).
- **`frontend/src/types/components.ts`**:
  - Add `AlbumsClientProps`, `AlbumDetailClientProps`, `AddToAlbumModalProps`.
  - Extend `SelectionDockProps` with optional `showAddToAlbum?: boolean`, `onAddToAlbum?: () => void`, `showMoveToLocked?: boolean`, `onMoveToLocked?: () => void`.
- **`frontend/src/lib/api.ts`**:
  - Add `fetchAlbums`, `createAlbum`, `fetchAlbumDetail`, `updateAlbum`, `deleteAlbum`, `addPhotosToAlbum`, `removePhotosFromAlbum`, and `albumZipUrl(albumId)`.
- **Route-Group Scoped Pages (Zero Parent-to-Child Skeleton Leakage)**:
  - `frontend/src/app/albums/(list)/page.tsx` + `loading.tsx` (`<AlbumsListSkeleton />`)
  - `frontend/src/app/albums/[id]/(detail)/page.tsx` + `loading.tsx` (`<MemoryDetailSkeleton />` or dedicated `<AlbumDetailSkeleton />`)
- **Components**:
  - `AlbumsClient.tsx`: Grid of album cards (`aspect-[4/3]` cover preview, title, `photo_count`, updated date) + **`+ New Album`** modal.
  - `AlbumDetailClient.tsx`: Back link (`<Link href="/albums">`), inline title edit, **`Download ZIP`** button, **`Delete Album`** confirmation modal, `PhotoTimelineView` with Shift+click range selection, `SelectionDock` (`Remove from Album`, `Download ZIP`, `Favorite`), and `PhotoLightbox` (with **`Set as Album Cover`** action).
  - `AddToAlbumModal.tsx`: Modal triggered from `SelectionDock` across **Gallery** (`SyncedPhotosView`), **Favorites**, **People Timeline** (`PersonTimelineClient`), and **Face Search** (`FaceSearchClient`) to add selected photos to an existing album or create a new album inline.
- **`Sidebar.tsx`**: Add `{ href: "/albums", label: "Albums", icon: FolderHeart }`.

---

## Part B: Locked / Hidden Folder (`/locked`)

### Goal
Allow users to **hide any photo** (individually from `PhotoLightbox` or in bulk via `SelectionDock`) so it is **completely excluded from every other page in the app** and **only visible inside the PIN-protected Hidden / Locked Photos folder (`/locked`)**.

### 1. Database Schema & Complete App-Wide Isolation (`backend/app/db.py`)
Inside `Database.init_schema()`:

```sql
ALTER TABLE photos ADD COLUMN IF NOT EXISTS is_locked BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_photos_is_locked ON photos (is_locked) WHERE is_locked = TRUE;

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

#### Mandatory Query Isolation (`is_locked = FALSE`)
Every non-vault query and asset endpoint in `backend/app/db.py` and `backend/app/main.py` **must** exclude hidden/locked photos (`p.is_locked = FALSE` / `is_locked = FALSE`):
- **Gallery & Favorites** (`/photos`, `/favorites` → `list_photos`)
- **Face Search & Semantic Search** (`/`, `/api/search`, `/api/search/semantic` → `get_photos_by_ids`, `get_photos_by_ids_with_scores`, `get_photos_by_hybrid_filters`)
- **People & Suggested People** (`/people`, `/people/[id]` → `list_people`, `person_photo_matches`, suggested face clustering)
- **Duplicate Cleaner** (`/culling` → `get_culling_candidates`)
- **Places Map** (`/places` → `get_photos_in_bounds`, `/api/places/photos`)
- **Memories** (`/memories`, `/memories/[id]`, `/memories/[id]/preview` → `on_this_day`, `event`, `person`, `year`)
- **Custom Albums** (`/albums`, `/albums/[id]`, `/api/albums/{id}/download` → `list_albums`, `get_album`, ZIP export)
- **Library Stats** (`/api/stats` → `photo_count` / `indexed_count`)
- **Bulk ZIP / Preview Helpers** (`/api/photos/zip` refuses or skips `is_locked = TRUE` unless unlocked)

### 2. PIN Security & Session Guard (`backend/app/main.py`)
- **PIN Hashing:** Store `locked_pin_hash` in `app_settings` using Python's `hashlib.pbkdf2_hmac("sha256", pin.encode(), salt, 200_000)` formatted as `salt_hex:hash_hex`.
- **Unlock Session Token:** On `POST /api/locked/unlock`, verify PIN via `hmac.compare_digest` and issue an `HttpOnly`, `SameSite=Lax` cookie `kwikpic_vault_session` signed with an HMAC-SHA256 server secret (`os.urandom(32)` or `KWIKPIC_VAULT_SECRET` env var) containing an expiry timestamp (`now + 15 minutes`). Sliding-window refresh on authenticated vault requests.
- **Asset Protection (`GET /api/images/{photo_id}` & `/api/thumbnails/{photo_id}`):**
  - If `photo["is_locked"]` is `True`:
    1. Require a valid `kwikpic_vault_session` cookie (return `403 Forbidden` otherwise).
    2. Serve with `Cache-Control: no-store, private` instead of `public, max-age=86400` so locked photos are never cached in shared browser caches.

### 3. Backend FastAPI Endpoints (`backend/app/main.py`)
- `GET /api/locked/status` → `{ has_pin: bool, unlocked: bool, count: int | None }` (`count` is only returned when `unlocked` is `True`)
- `POST /api/locked/pin` → `{ current_pin?: str, new_pin: str }` (validates 4–6 numeric digits; requires `current_pin` if `has_pin` is already `True`)
- `POST /api/locked/unlock` → `{ pin: str }` → sets `kwikpic_vault_session` cookie (`401` on invalid PIN)
- `POST /api/locked/lock` → clears `kwikpic_vault_session` cookie
- `GET /api/locked/photos` → requires valid session; paginated list of locked photos
- `POST /api/locked/move` → `{ photo_ids: list[int] }`; sets `is_locked = TRUE` (requires `has_pin == True`; returns `400` with `"Set up a Locked Folder PIN first"` if no PIN exists yet)
- `POST /api/locked/unhide` → requires valid session; sets `is_locked = FALSE` for `{ photo_ids: list[int] }`

### 4. Frontend Types, API & UI
- **`frontend/src/types/face-search.ts` & `components.ts`**:
  - `LockedStatusResponse` (`has_pin`, `unlocked`, `count`), `LockedFolderClientProps`.
- **`frontend/src/lib/api.ts`**:
  - Add `fetchLockedStatus`, `setLockedPin`, `unlockLockedFolder`, `lockLockedFolder`, `fetchLockedPhotos`, `movePhotosToLocked`, `unhideLockedPhotos` (all with `credentials: "include"`).
- **Route & Skeleton**:
  - `frontend/src/app/locked/page.tsx` + `loading.tsx` (`<LockedFolderSkeleton />` showing sidebar rail + centered PIN vault card).
- **`LockedFolderClient.tsx`**:
  - **Setup State (`!has_pin`):** Clean PIN creation card (4–6 digit PIN + confirm PIN) with info note that locked photos are hidden from Gallery, Search, People, Places, and Memories.
  - **Locked State (`has_pin && !unlocked`):** Centered `Lock` icon + numeric PIN input + error feedback.
  - **Unlocked State (`unlocked`):** Header with **`Lock Now`** and **`Change PIN`** buttons, `PhotoTimelineView` + `PhotoLightbox` + `SelectionDock` with **`Unhide (Move to Gallery)`** (`unhide`) and **`Delete`** actions.
- **Hide Photo Integration (All App Photo Views):**
  - **Bulk Hide (`SelectionDock.tsx`):** Add **`Hide`** (`EyeOff` / `Lock` icon) button in Gallery (`SyncedPhotosView`), Favorites, People Timeline (`PersonTimelineClient`), Face Search (`FaceSearchClient`), and Album Detail (`AlbumDetailClient`).
  - **Single-Photo Hide (`PhotoLightbox.tsx`):** Add a **`Hide photo`** (`EyeOff`) action button in the lightbox toolbar so a user can hide the currently viewed photo in 1 click (with confirmation modal) and immediately remove it from the current view's list.
  - **First-Time PIN Guard:** If `has_pin` is `false` when clicking **Hide**, prompt the user to set up their Hidden Folder PIN right inside a modal (or link to `/locked`) before hiding.
- **`Sidebar.tsx`**: Add `{ href: "/locked", label: "Hidden Photos", icon: Lock }` (never display hidden photo count in the sidebar).

---

## Verification Plan

### 1. Backend Automated Tests (`backend/tests/`)
- Add `backend/tests/test_albums_and_locked.py`:
  - **Albums:** Create album, add/remove photos, update title/cover, verify ZIP stream contains expected files, delete album and verify underlying photos remain in DB.
  - **Locked Folder:** Set PIN, verify wrong PIN returns `401`, unlock returns cookie, move photo to Locked Folder, verify photo is excluded from `/api/photos`, `/api/search/semantic`, `/api/people`, `/api/memories`, `/api/places/points`, and `/api/culling/groups`. Verify `/api/images/{id}` returns `403` when locked and `200` with `Cache-Control: no-store` when unlocked. Unhide photo and verify it reappears in `/api/photos`.

### 2. Frontend Static Checks
```bash
cd /Users/dishen/Downloads/kwikpic/frontend && npx tsc --noEmit && npm run lint && TMPDIR=/tmp bun x knip
```

### 3. Manual / Browser E2E
1. Select photos in `/photos` → click **`+ Add to Album`** → create `"Wedding Reception"` → verify `/albums` and `/albums/[id]` show the photos and ZIP download works.
2. Visit `/locked` → set a 4-digit PIN → lock it → return to `/photos`, select a photo → click **`Move to Locked`** → confirm it disappears from `/photos`, `/people`, and `/memories`.
3. Return to `/locked` → unlock with PIN → verify photo appears and **`Move back to Gallery`** restores it.
