---
name: memories
description: Daily rotating photo highlights (On This Day, Events, People Spotlights, Year in Review) with quality-based hero picking, persistent seen/saved/dismissed interactions, story playback, and grid detail views. Use when working on /memories, /memories/[id]/preview, /memories/[id], or memory rotation rules.
status: Verified
routes: ["/memories", "/memories/[id]/preview", "/memories/[id]"]
apis: ["GET /api/memories", "POST /api/memories/{memory_id}/seen", "POST /api/memories/{memory_id}/save", "POST /api/memories/{memory_id}/dismiss"]
tables: ["photos", "faces", "synced_folders", "people", "person_members", "person_photo_matches", "memory_interactions"]
mvs: []
last_verified: "2026-12-29"
---

# Feature: Memories (`memories`)

## Scope & Boundaries

- **Use when:**
  - Editing `/memories`, `/memories/[id]/preview`, or `/memories/[id]`.
  - Modifying `MemoriesClient`, `MemoryStoryModal`, `MemoryPreviewSkeleton`, or `memoriesService`.
  - Adjusting `backend/app/services/memories.py`, `Database.get_memory_source_data`, or `memory_interactions` endpoints (`seen`, `save`, `dismiss`).
- **Do NOT use when:**
  - Editing duplicate/burst culling UI or union-find clustering (only `score_photo_quality` is imported from `culling.py`).
  - Editing user-curated or rule-based albums (see [albums-and-smart-albums](../albums-and-smart-albums/README.md)).

## A. Feature Overview & Page Docs

Memories auto-curates up to 16 daily rotating story collections from the library across four categories: **On This Day** (`otd-{yr}`), **Event Highlights** (`event-{YYYY-MM-DD}-{folder_id}`), **People Spotlights** (`person-{person_id}`), and **Year in Review** (`year-{yr}`). Viewed stories expire from the daily pool the next calendar day unless bookmarked (`saved = TRUE`), while `dismissed = TRUE` hides a memory permanently.

- Page documentation:
  - [memories.md](../../pages/memories.md)
  - [memory-preview.md](../../pages/memory-preview.md)
  - [memory-grid.md](../../pages/memory-grid.md)

## B. Complete Functionality

- **Memory Grid (`/memories`):**
  - Displays curated daily stories in a responsive 1–4 column card grid using `previewImageUrl(cover_photo_id)`.
  - Filter tabs: `All`, `Events`, `People`, `Years`, `Saved`.
  - Shows a `Viewed` badge when `seen_today === true` (outside the `Saved` tab) and a persistent Bookmark toggle (`toggleMemorySaved`).
  - `Refresh` button forces `GET /api/memories?refresh=true` bypassing both browser/memory and backend caches.
- **Full-Screen Story Playback (`/memories/[id]/preview`):**
  - Launches `MemoryStoryModal` with 5-second auto-advancing segmented progress bars, play/pause toggle, `Previous` / `Up next` peek cards (on `xl:` viewports), favorite star toggle, download original link, save bookmark, and bottom chevron pill to open the grid view.
  - Marks the memory as seen via `POST /api/memories/{memory_id}/seen` once per mount (guarded by `markedSeenRef`).
  - Keyboard shortcuts: `Escape` (close to `/memories`), `ArrowLeft` / `ArrowRight` (step photo, auto-advancing to `nextMemory` at the end), `Space` (toggle play/pause).
  - Image fallback: renders `previewImageUrl(photo_id)`, falling back to `thumbnailUrl(photo_id)` on `onError`.
  - Displays `MemoryPreviewSkeleton` during client navigation transitions and SSR streaming.
- **Memory Detail Grid (`/memories/[id]`):**
  - Displays all hero shots for a collection in `PhotoTimelineView` (`groupByDate={false}`, `showFavoriteToggle`), with a `Play Story` CTA and `PhotoLightbox` integration.

## C. Business Logic & Key Formulas

- **Hero Quality Score (`score_photo_quality` in `backend/app/services/culling.py`):**
  ```python
  score = 0.0
  if is_favorite:
      score += 1000.0
  if face_count > 0:
      score += min(max(max_blur_score, 0.0), 40.0) * 1.5      # max 60
      score += max(0.0, 1.0 - min(max(min_yaw_ratio, 0.0), 1.0)) * 25.0
      score += min(max(max_eye_span_ratio, 0.0), 0.45) * 20.0 # max 9
      score += min(max(avg_det_score, 0.0), 1.0) * 15.0
  megapixels = (width * height) / 1_000_000.0
  score += min(max(megapixels, 0.0), 24.0) * 0.5              # max 12
  size_mb = file_size / (1024.0 * 1024.0)
  score += min(max(size_mb, 0.0), 50.0) * 0.05                # max 2.5
  return round(score, 2)
  ```
- **Burst Diversity Picker (`pick_diverse_hero_shots`):**
  - Ranks candidates by `(-score_photo_quality, -taken_ts, photo_id)`.
  - Skips any candidate within `min_gap_seconds` of an already picked photo in the **same `folder_id`**, pushing skipped items to `overflow`.
  - Backfills from `overflow` if `len(picked) < limit`.
  - Re-sorts final selection chronologically (`taken_ts ASC, photo_id ASC`) for natural story playback and strips temporary `taken_ts`.
- **Category Thresholds & Caps (`get_memory_source_data` + `build_memories_collections`):**

| Kind | Memory ID Format | SQL Window / Threshold | Pool Cap | Hero `limit` | `min_gap_seconds` | Min Hero Count |
| --- | --- | --- | --- | --- | --- | --- |
| `on_this_day` | `otd-{yr}` | `year < current_year`, `month = target_month`, `day BETWEEN max(1, target_day-3) AND min(31, target_day+3)` | `180` rows | `18` | `20` | `1` |
| `event` | `event-{YYYY-MM-DD}-{folder_id}` | `HAVING COUNT(*) >= 25` grouped by `(DATE, folder_id)` | `40` days, `90`/day | `20` | `30` | `3` |
| `person` | `person-{person_id}` | Non-group people (`NOT EXISTS person_members`), `>= 5` matched photos above `default_threshold` | `24` people, `75`/person | `16` | `45` | `3` |
| `year` | `year-{yr}` | `HAVING COUNT(*) >= 10` grouped by year | `12` years, `75`/year | `16` | `120` | `3` |

- **Daily Rotation Precedence (`_daily_sort_key`):**
  - `kind_priority = 0` for `on_this_day`, `1` for all other kinds.
  - Secondary key: `sha256(f"{today_str}:{memory_id}")` hex digest (deterministic per calendar day).
  - Final daily list sliced to `DAILY_MEMORIES_LIMIT = 16`.
- **Interaction Lifecycle (`memory_interactions`):**
  - `dismissed == True`: excluded from both `memories` and `saved_memories`.
  - `seen_date == today`: `seen_today = True` (still shown today with `Viewed` badge).
  - `seen_date < today`: `expired = True` (excluded from `memories`, retained in `saved_memories` if `saved == True`).
- **Story Playback Timings (`MemoryStoryModal`):** `SLIDE_DURATION_MS = 5000`, `TICK_MS = 50`.

## D. End-to-End Execution Flow

```mermaid
sequenceDiagram
    participant U as User / Browser
    participant SSR as memories pages
    participant MC as MemoriesClient
    participant API as FastAPI main.py
    participant SVC as memories.py
    participant DB as Database (db.py)

    U->>SSR: Navigate to /memories or /memories/[id]/preview
    SSR->>API: Promise.all([getLibraryStats(), getMemoriesData()])
    API->>API: Check memories_cache[(year, month, day)]
    alt Cache miss or refresh=true
        API->>DB: get_memory_source_data(month, day, year) [is_locked = FALSE]
        API->>DB: get_memory_interactions()
        API->>SVC: build_memories_collections(raw, year, today, interactions)
        SVC-->>API: (daily_memories[:16], saved_memories)
        API->>API: Store in memories_cache
    end
    API-->>SSR: MemoriesResponse
    SSR-->>MC: Hydrate initialStats, initialMemories
    U->>MC: Open story (/memories/[id]/preview)
    MC->>API: POST /api/memories/{memory_id}/seen
    API->>DB: mark_memory_seen(id, today)
    API->>API: memories_cache.clear()
    MC->>U: Render MemoryStoryModal (5s auto-advance)
```

## E. Key Types & Interfaces

From [face-search.ts](../../../frontend/src/types/face-search.ts):

```typescript
export interface MemoryCollection {
  id: string;
  kind: "on_this_day" | "event" | "person" | "year";
  title: string;
  subtitle: string;
  cover_photo_id: number;
  photo_count: number;
  photos: SearchMatch[];
  seen_today?: boolean;
  saved?: boolean;
}

export interface MemoriesResponse {
  generated_at: string;
  memories: MemoryCollection[];
  saved_memories?: MemoryCollection[];
}
```

From [components.ts](../../../frontend/src/types/components.ts):

```typescript
export interface MemoriesClientProps {
  initialStats?: LibraryStats | null;
  initialMemories?: MemoriesResponse | null;
  initialMemoryId?: string | null;
  initialView?: "grid" | "preview";
}

export interface MemoryStoryModalProps {
  memory: MemoryCollection | null;
  prevMemory?: MemoryCollection | null;
  nextMemory?: MemoryCollection | null;
  onSelectMemory?: (memory: MemoryCollection) => void;
  onViewGrid?: (memory: MemoryCollection) => void;
  onClose: () => void;
  onToggleFavorite?: (photoId: number, nextFavorite: boolean) => void;
  onToggleSaved?: (memoryId: string, nextSaved: boolean) => void;
}
```

## F. Frontend & Backend Implementation

- **App Routes:**
  - `frontend/src/app/memories/(list)/page.tsx` — `Promise.all([getLibraryStats(), getMemoriesData()])`.
  - `frontend/src/app/memories/[id]/preview/page.tsx` — `Promise.all([params, getLibraryStats(), getMemoriesData()])`, passes `initialView="preview"`.
  - `frontend/src/app/memories/[id]/(grid)/page.tsx` — awaits `params`, then `Promise.all([getLibraryStats(), getMemoriesData()])`.
- **Components:** `MemoriesClient.tsx`, `MemoryStoryModal.tsx`, `MemoryPreviewSkeleton.tsx`, plus `PhotoTimelineView`, `PhotoLightbox`, `Sidebar`, `PageTransition`.
- **Caching Layers:**
  - Client cache (`frontend/src/lib/api.ts`): `fetchMemories` uses `CACHE_TTLS.memoriesMs` = **10 minutes** (`600_000` ms) with key `"memories:daily"`.
  - SSR service cache (`frontend/src/lib/memoriesService.ts`): `getMemoriesData` uses `React.cache(...)` + `getGlobalCache("memories:data", 200)` with `CACHE_TTLS.statsIdleMs` (**1 hour** = `3_600_000` ms). Cleared by `invalidateMemoriesCache()` on `"all"`, `"photos"`, and `"memories"` invalidation scopes.
  - Backend RAM cache (`backend/app/main.py`): `memories_cache: dict[tuple[int, int, int], dict]` guarded by `memories_cache_lock`; cleared on `/seen`, `/save`, `/dismiss`, `_invalidate_cluster_cache()`, and `_invalidate_stats_cache()`.
- **Backend Endpoints (`backend/app/main.py`):**
  - `GET /api/memories?month=&day=&refresh=`
  - `POST /api/memories/{memory_id}/seen`
  - `POST /api/memories/{memory_id}/save` (`SaveMemoryRequest { saved: bool = True }`)
  - `POST /api/memories/{memory_id}/dismiss`

## G. Database Structure & Materialized Views

**Materialized Views:** `mvs: []` — KwikPic defines **no** PostgreSQL Materialized Views. Memory generation runs on-demand against live tables and caches the serialized JSON payload in `memories_cache` (RAM) and client/SSR TTL caches.

| Table | Purpose / Key Columns |
| --- | --- |
| `memory_interactions` | `memory_id TEXT PRIMARY KEY`, `seen_date DATE`, `saved BOOLEAN NOT NULL DEFAULT FALSE`, `dismissed BOOLEAN NOT NULL DEFAULT FALSE`, `updated_at TIMESTAMPTZ` |
| `photos` | Source photos filtered by `is_locked = FALSE`, timestamp `COALESCE(taken_at, to_timestamp(mtime))`, `is_favorite`, `width`, `height`, `file_size`, `folder_id` (dominant color columns dropped) |
| `faces` | Per-photo aggregates: `face_count`, `MAX(blur_score)`, `AVG(det_score)`, `MIN(yaw_ratio)`, `MAX(eye_span_ratio)` |
| `people` / `person_members` / `person_photo_matches` | Drives non-group people spotlights (pinned people ordered first, threshold join on `default_threshold`) |
| `synced_folders` | Provides `display_name` for event highlight titles |

## H. Edge Cases, Guardrails & Verification

- **No Automatic Dismiss UI:** `POST /api/memories/{memory_id}/dismiss` is implemented on the backend, while `MemoriesClient` currently exposes Save/Bookmark and Seen tracking (no dismiss button).
- **Save Preserves Expired Memories:** Calling `POST /api/memories/{memory_id}/save` sets `saved = TRUE` without clearing `seen_date`, keeping the memory visible under the `Saved` tab after next-day rotation.
- **No `is_locked` Leaks:** All four SQL queries in `get_memory_source_data` enforce `p.is_locked = FALSE`.
- **Single-Burst Overflow Fill:** If a single-burst event has fewer unique timestamps than `limit`, `pick_diverse_hero_shots` backfills from `overflow` rather than returning an under-filled story.
- **URI Encoding:** Memory IDs are encoded with `encodeURIComponent(memoryId)` in routes and API paths, and decoded with `decodeURIComponent(id)` in SSR pages.
- **SSR vs Client Cache TTL:** Keep in mind `fetchMemories` uses `CACHE_TTLS.memoriesMs` (10 min), whereas `memoriesService.ts` checks `CACHE_TTLS.statsIdleMs` (1 hr) and relies on `invalidateMemoriesCache()` via `/api/cache/invalidate` on mutations.
- **Verification:**
  ```bash
  cd frontend && npm run lint && npx tsc --noEmit && bun x knip
  cd backend && uv run pytest tests/test_memories.py tests/test_memories_rotation.py -v
  ```

## I. Source Code References

| File | Responsibility |
| --- | --- |
| `frontend/src/app/memories/(list)/page.tsx` | SSR list entrypoint |
| `frontend/src/app/memories/[id]/preview/page.tsx` | SSR story playback entrypoint (`Promise.all([params, getLibraryStats(), getMemoriesData()])`) |
| `frontend/src/app/memories/[id]/(grid)/page.tsx` | SSR memory photo grid entrypoint |
| `frontend/src/components/MemoriesClient.tsx` | Grid filtering, save/favorite state, preview/grid routing, seen tracking |
| `frontend/src/components/MemoryStoryModal.tsx` | Full-screen 5s story player with peek cards and keyboard navigation |
| `frontend/src/components/MemoryPreviewSkeleton.tsx` | Loading skeleton matching `MemoryStoryModal` layout |
| `frontend/src/lib/memoriesService.ts` | `React.cache` + global RAM cache for SSR fetches |
| `frontend/src/lib/api.ts` | `fetchMemories` (10-min TTL), `markMemorySeen`, `toggleMemorySaved` |
| `backend/app/services/memories.py` | `pick_diverse_hero_shots`, `_daily_sort_key`, `build_memories_collections` |
| `backend/app/services/culling.py` | Shared `score_photo_quality` formula |
| `backend/app/main.py` | `GET /api/memories`, `POST /api/memories/{id}/seen|save|dismiss`, `memories_cache` |
| `backend/app/db.py` | `get_memory_source_data`, `get_memory_interactions`, `mark_memory_seen`, `set_memory_saved`, `dismiss_memory` |
| `backend/tests/test_memories.py` | Core memories generation tests |
| `backend/tests/test_memories_rotation.py` | Daily rotation, seen expiry, and saved persistence tests |
