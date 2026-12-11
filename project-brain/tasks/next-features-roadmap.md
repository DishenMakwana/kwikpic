# KwikPic Next-Phase Features Specification

> **Status:** Proposed  
> **Scope:** 3 user-facing library management & privacy features built on KwikPic's PostgreSQL (`kwikpic` schema) + FastAPI + Next.js App Router architecture.

| # | Feature | Route | Effort | Primary Benefit |
|---|---|---|---|---|
| 1 | **Trash / Recycle Bin** | `/trash` | Low–Med | Safe 30-day soft-delete, restore, and permanent purge across Gallery, People, Places, Memories, and Duplicate Cleaner |
| 2 | **Custom Albums** | `/albums`, `/albums/[id]` | Medium | User-curated collections with multi-select/drag-and-drop assignment, cover selection, and ZIP export |
| 3 | **Locked / Hidden Folder** | `/locked` | Medium | PIN-protected private vault hidden from Gallery, Search, Memories, People, and Places |

---

## 1. Trash / Recycle Bin (`/trash`)

### Goal
Replace immediate permanent disk/DB deletion with a **30-day soft-delete Recycle Bin**, matching Google Photos and Apple Photos behavior.

### Database Changes (`backend/app/db.py`)
Add soft-delete column to `photos`:
```sql
ALTER TABLE photos ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_photos_deleted_at ON photos (deleted_at) WHERE deleted_at IS NOT NULL;
```

### Query Filtering Rule
Every standard read query (`GET /api/photos`, `/api/search`, `/api/search/semantic`, `/api/people/{id}`, `/api/places/points`, `/api/memories`, `/api/culling/groups`, `/api/stats`) **must** include `deleted_at IS NULL` so trashed photos disappear immediately from all views.

### Backend API Endpoints (`backend/app/main.py`)
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/photos/delete` | Sets `deleted_at = NOW()` (soft-delete) instead of unlinking files; accepts `{ photo_ids: number[] }` |
| `GET` | `/api/trash` | Lists trashed photos (`deleted_at IS NOT NULL`), ordered by `deleted_at DESC`, with `days_remaining` (`30 - age`) |
| `POST` | `/api/trash/restore` | Clears `deleted_at = NULL` for `{ photo_ids: number[] }` |
| `POST` | `/api/trash/purge` | Permanently deletes `{ photo_ids: number[] }` (or all when `all: true`) from disk + `photos` / `faces` / `photo_embeddings` / `person_photo_matches` |
| *Background* | `purge_expired_trash()` | Auto-purges photos where `deleted_at < NOW() - INTERVAL '30 days'` on app startup / periodic maintenance |

### Frontend UI (`/trash`)
- **Sidebar:** Add `Trash` (`Trash2` icon) with optional trashed-photo count badge.
- **Page (`src/app/trash/(list)/page.tsx` + `loading.tsx`):**
  - Header banner: `"Items in Trash are permanently deleted after 30 days"`, with `"Empty Trash"` button (confirmation modal).
  - Multi-select toolbar (including Shift+click range select): **`Restore`** (emerald) and **`Delete Permanently`** (red with confirmation modal).
  - Thumbnail badge showing remaining days (e.g., `29d left`).
- **Delete Confirmation Modals (Gallery / People / Duplicate Cleaner):**
  - Update copy from permanent deletion warning to `"Move N photo(s) to Trash? You can restore them within 30 days."`

---

## 2. Custom Albums (`/albums`, `/albums/[id]`)

### Goal
Allow users to organize photos into custom, shareable collections independent of filesystem folders or AI-generated Memories.

### Database Changes (`backend/app/db.py`)
```sql
CREATE TABLE IF NOT EXISTS albums (
  id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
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
```

### Backend API Endpoints (`backend/app/main.py`)
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/albums` | List all albums with `photo_count` and `cover_photo_id` (excluding trashed/locked photos) |
| `POST` | `/api/albums` | Create album `{ title, description?, photo_ids? }` |
| `GET` | `/api/albums/{id}` | Fetch album metadata and ordered photo list |
| `PATCH` | `/api/albums/{id}` | Rename album, update description, or set `cover_photo_id` |
| `DELETE` | `/api/albums/{id}` | Delete album container only (never deletes photos) |
| `POST` | `/api/albums/{id}/photos` | Add `{ photo_ids: number[] }` to album |
| `DELETE` | `/api/albums/{id}/photos` | Remove `{ photo_ids: number[] }` from album |
| `GET` | `/api/albums/{id}/download` | Stream album photos as a `.zip` archive |

### Frontend UI (`/albums`, `/albums/[id]`)
- **Sidebar:** Add `Albums` (`FolderHeart` or `BookImage` icon).
- **Albums Directory (`/albums`):**
  - Grid of album cover cards (`photo_count`, title, updated date) + **`+ New Album`** modal.
  - Route-grouped `(list)/loading.tsx` skeleton matching the card grid.
- **Album Detail (`/albums/[id]`):**
  - Dedicated sub-route with `<Link href="/albums">` back navigation, inline rename, **`Download ZIP`**, **`Set as Cover`**, and **`Remove from Album`**.
  - **Multi-Select Integration:** Add **`+ Add to Album`** button to the floating selection bar in Gallery (`SyncedPhotosView`), People (`PersonTimelineClient`), Favorites, and Search results, opening a quick-picker modal to add selected photos to an existing or newly created album.

---

## 3. Locked / Hidden Folder (`/locked`)

### Goal
Provide a PIN-protected private vault where sensitive photos are completely hidden from all normal feeds, AI search, face clustering, and previews.

### Database Changes (`backend/app/db.py`)
```sql
ALTER TABLE photos ADD COLUMN IF NOT EXISTS is_locked BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX IF NOT EXISTS idx_photos_is_locked ON photos (is_locked) WHERE is_locked = TRUE;

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Stores `locked_pin_hash` (PBKDF2 / bcrypt salted hash)
```

### Query & Privacy Isolation Rules
- Every non-vault endpoint (`Gallery`, `Favorites`, `Face Search`, `Semantic Search`, `People`, `Suggested People`, `Places`, `Memories`, `Duplicate Cleaner`, `Albums`, `Stats`) **must** filter `is_locked = FALSE AND deleted_at IS NULL`.
- `GET /api/images/{photo_id}` must verify a valid short-lived unlock session header/cookie when serving a photo with `is_locked = TRUE` so locked thumbnails cannot be scraped directly without unlocking.

### Backend API Endpoints (`backend/app/main.py`)
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/locked/status` | Returns `{ has_pin: boolean, unlocked: boolean, count: number }` |
| `POST` | `/api/locked/pin` | Set initial PIN or change existing PIN `{ current_pin?, new_pin }` |
| `POST` | `/api/locked/unlock` | Verify PIN `{ pin }` and issue an `HttpOnly` short-lived unlock token (e.g., 15-minute idle timeout) |
| `POST` | `/api/locked/lock` | Immediately clear unlock session |
| `GET` | `/api/locked/photos` | Requires valid unlock session; returns locked photos |
| `POST` | `/api/locked/move` | Set `is_locked = TRUE` for `{ photo_ids: number[] }` |
| `POST` | `/api/locked/unhide` | Requires valid unlock session; sets `is_locked = FALSE` for `{ photo_ids: number[] }` |

### Frontend UI (`/locked`)
- **Sidebar:** Add `Locked Folder` (`Lock` icon) without exposing photo count when locked.
- **PIN Gate (`/locked`):**
  - First visit: **"Set up 4–6 digit PIN"** setup flow with confirmation.
  - Subsequent visits: Clean dark PIN pad (`Lock` icon + numeric input + auto-lock timer).
  - Unlocked state: Photo grid with Lightbox, **`Move back to Gallery`** (unhide), **`Move to Trash`**, and **`Lock Now`** button.
- **Selection Action:** Add **`Move to Locked Folder`** action in Gallery / People multi-select bar (with confirmation modal).

---

## Verification Checklist (Per Feature)
1. **Backend (`pytest`):** Test soft-delete + restore + 30-day purge, album CRUD + ZIP stream, and PIN hashing + locked-image access guard.
2. **Frontend (`tsc --noEmit`, `npm run lint`, `bun x knip`):** Ensure strict TypeScript interfaces in `src/types/`, route-group `loading.tsx` skeletons, and zero dead code.
3. **Browser E2E:** Verify Trash restore re-appears in Gallery/People, Album multi-select assignment works, and Locked Folder photos remain invisible in Gallery, Search, Memories, and People until unlocked.
