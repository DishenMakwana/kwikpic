# Page Doc: Memories List (`/memories`)

> **Parent Feature:** [Memories (`memories`)](../features/memories/README.md) · **Last Verified:** 2026-12-29

---

## 1. Route, Entrypoint & Implemented Features

| Property | Value |
| :--- | :--- |
| **URL Route** | `/memories` |
| **Entrypoint File** | [frontend/src/app/memories/(list)/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/memories/(list)/page.tsx) |
| **Dynamic Mode** | `export const dynamic = "force-dynamic";` |
| **Loading Skeleton** | [frontend/src/app/memories/(list)/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/memories/(list)/loading.tsx) -> `<MemoriesListSkeleton />` (`PageSkeletons.tsx`) |
| **URL Search Params** | None |
| **Primary Client View** | [MemoriesClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/MemoriesClient.tsx) (with `initialMemoryId = null`, `initialView = "grid"`) |
| **SSR Parallel Fetch** | `Promise.all([getLibraryStats().catch(() => null), getMemoriesData().catch(() => null)])` |

**Concrete Implemented Features:**
- Daily rotating curated story cards (up to `DAILY_MEMORIES_LIMIT = 16`) across 4 kinds: `on_this_day`, `event`, `person`, and `year`.
- Deterministic SHA-256 daily rotation prioritizing `on_this_day` stories first, while expiring previously viewed stories (`seen_date < today`) on the next calendar day.
- Category filter pills: **All**, **Events**, **People**, **Years**, and **Saved** (bookmarked memories kept permanently regardless of daily rotation).
- Bookmark save/unsave toggle (`POST /api/memories/{id}/save`) and **Viewed** badge (`seen_today === true`).
- Manual **Refresh** button calling `GET /api/memories?refresh=true` to bypass both client `sessionStorage`/memory cache and backend `memories_cache`.
- Clicking a card image or title sets `navigatingToPreview = true` (showing `<MemoryPreviewSkeleton />` immediately for zero-latency transition) and routes to `/memories/[id]/preview`.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
  subgraph PG["PostgreSQL (kwikpic schema)"]
    PHOTOS["photos (is_locked = FALSE)"]
    FACES["faces (blur, det, yaw, eye_span)"]
    PEOPLE["people + person_photo_matches"]
    SF["synced_folders"]
    INTER["memory_interactions (seen_date, saved, dismissed)"]
  end

  subgraph BE["FastAPI Backend (main.py + memories.py + culling.py)"]
    CACHE["memories_cache dict[(year, month, day)]"]
    SRC["db.get_memory_source_data()"]
    QUAL["culling.score_photo_quality()"]
    BUILD["memories.build_memories_collections()"]
    API["GET /api/memories?refresh=bool"]
    SAVE["POST /api/memories/{id}/save"]
  end

  subgraph SSR["Next.js SSR (memories/(list)/page.tsx)"]
    SVC_MEM["memoriesService.getMemoriesData()"]
    SVC_ST["statsService.getLibraryStats()"]
  end

  subgraph UI["Client Components"]
    CLIENT["MemoriesClient.tsx"]
    SKELETON["MemoryPreviewSkeleton.tsx"]
  end

  PHOTOS --> SRC
  FACES --> SRC
  PEOPLE --> SRC
  SF --> SRC
  INTER --> BUILD
  SRC --> BUILD
  QUAL --> BUILD
  BUILD --> CACHE --> API --> SVC_MEM --> CLIENT
  SVC_ST --> CLIENT
  CLIENT -->|"bookmark click"| SAVE --> INTER
  SAVE -->|"clears"| CACHE
  CLIENT -->|"card click"| SKELETON
```

---

## 3. Function-by-Function Deep Walkthroughs

### 3.1 `db.get_memory_source_data`
- **Source & Signature:** [backend/app/db.py:3455](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/db.py#L3455) — `get_memory_source_data(self, target_month: int, target_day: int, current_year: int) -> dict`
- **Step-by-Step Candidate Pools (all strictly `p.is_locked = FALSE`):**
  1. **On This Day (`on_this_day`):** Previous years (`year < current_year`), same `target_month`, `DAY BETWEEN max(1, target_day - 3) AND min(31, target_day + 3)`, ordered by `yr DESC, is_favorite DESC, max_blur_score DESC`, `LIMIT 180`.
  2. **Major Events (`events`):** Grouped by `(DATE(taken_at/mtime), folder_id)` with `HAVING COUNT(*) >= 25`, top `40` days by `(photo_count DESC, event_date DESC)`. Up to `90` candidate photos per event.
  3. **People Spotlights (`people_spotlights`):** Non-group people (`NOT EXISTS` in `person_members`), ordered by `is_pinned DESC, id ASC`, `LIMIT 24`. Keeps people with `>= 5` matching photos (up to `75` candidates per person, matching `ppm.similarity >= COALESCE(pe.default_threshold, 0.55)`).
  4. **Year in Review (`years`):** Years with `HAVING COUNT(*) >= 10`, top `12` years descending, up to `75` candidates per year.

### 3.2 `memories.pick_diverse_hero_shots` & `culling.score_photo_quality`
- **Sources:** [backend/app/services/memories.py:11](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/services/memories.py#L11), [backend/app/services/culling.py:25](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/services/culling.py#L25)
- **Quality Score Formula (`score_photo_quality`):**
  ```text
  score = (1000.0 if is_favorite else 0.0)
        + if face_count > 0:
            min(max(max_blur_score, 0.0), 40.0) * 1.5
          + max(0.0, 1.0 - min(max(min_yaw_ratio, 0.0), 1.0)) * 25.0
          + min(max(max_eye_span_ratio, 0.0), 0.45) * 20.0
          + min(max(avg_det_score, 0.0), 1.0) * 15.0
        + min(max(megapixels, 0.0), 24.0) * 0.5
        + min(max(size_mb, 0.0), 50.0) * 0.05
  ```
- **Burst Spacing Algorithm:**
  1. Ranks candidates by `(-score_photo_quality, -taken_ts, photo_id)`.
  2. Iterates ranked items; if an already-picked item shares the same `folder_id` with `|ts - pts| < min_gap_seconds`, pushes item to `overflow`.
  3. Fills remaining slots up to `limit` from `overflow` if still short.
  4. Re-sorts selected heroes chronologically (`(taken_ts ASC, photo_id ASC)`) and strips internal `taken_ts`.
- **Per-Kind Hero Limits & Burst Gaps:**

| Kind | Memory ID Format | Hero Limit | `min_gap_seconds` | Min Photos |
| :--- | :--- | :--- | :--- | :--- |
| `on_this_day` | `otd-{yr}` | `18` | `20` | `1` |
| `event` | `event-{YYYY-MM-DD}-{folder_id}` | `20` | `30` | `3` |
| `person` | `person-{person_id}` | `16` | `45` | `3` |
| `year` | `year-{yr}` | `16` | `120` | `3` |

### 3.3 `memories.build_memories_collections` & `_daily_sort_key`
- **Source:** [backend/app/services/memories.py:76](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/services/memories.py#L76)
- **Precedence & Expiry:**
  1. Skips any memory where `interactions[id].dismissed == True`.
  2. Marks `seen_today = (seen_date == today)` and `expired = (seen_date is not None and seen_date < today)`.
  3. Appends to `saved_memories` if `saved == True` (even if `expired`).
  4. Appends to `daily_pool` only if `not expired`.
  5. Sorts `daily_pool` by `(0 if kind == "on_this_day" else 1, sha256(f"{today_str}:{id}").hexdigest())`.
  6. Slices `daily_pool[:16]` (`DAILY_MEMORIES_LIMIT`).

---

## 4. UI-to-Code Lineage Matrix

| Visible UI Element | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Page subtitle count | `MemoriesClient` | `filteredMemories.length` | Client `useMemo` filter | `GET /api/memories` |
| Kind filter pills (`All/Events/People/Years/Saved`) | `MemoriesClient` | `filterKind` | Client filter (`savedMemories` vs `memories`) | `memory_interactions.saved`, `memory.kind` |
| Card cover image | `MemoriesClient` | `memory.cover_photo_id` (`hero[0].photo_id`) | `previewImageUrl(cover_photo_id)` | `GET /api/images/{id}?prefer_preview=true` |
| Card kind badge | `MemoriesClient` | `memory.kind` | `KIND_LABELS[memory.kind]` | `build_memories_collections` |
| Viewed pill badge | `MemoriesClient` | `memory.seen_today` | `seen_date == today` | `memory_interactions.seen_date` |
| Bookmark toggle button | `MemoriesClient` | `memory.saved` | `toggleMemorySaved` | `POST /api/memories/{id}/save` |
| Title & subtitle | `MemoriesClient` | `memory.title`, `subtitle`, `photo_count` | `build_memories_collections` | `photos`, `synced_folders`, `people` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params / Sync:** None on `/memories`. Clicking a card navigates via `router.push("/memories/${id}/preview")` (or `<Link>`).
- **Important Live-Code Cache TTL Distinction:**
  - Client-side `fetchMemories()` in [frontend/src/lib/api.ts:1166](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/lib/api.ts#L1166) caches `"memories:daily"` in `memoryCache` + `sessionStorage` using **`CACHE_TTLS.memoriesMs = 10 * 60 * 1000` (10 min)**.
  - SSR-side `getMemoriesData()` in [frontend/src/lib/memoriesService.ts:21](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/lib/memoriesService.ts#L21) checks `getGlobalCache("memories:data")` using **`CACHE_TTLS.statsIdleMs` (`3_600_000 ms` / 1 hour)**.
- **Backend RAM Cache:** `memories_cache: dict[tuple[int, int, int], dict]` keyed by `(current_year, target_month, target_day)` with no automatic TTL — cleared on `refresh=true`, `/seen`, `/save`, `/dismiss`, `_invalidate_cluster_cache()`, and `_invalidate_stats_cache()`.
- **Invalidation:** `invalidateCache("memories:", "memories")` clears client `sessionStorage`/memory cache, calls `invalidateMemoriesCache()`, and posts `{ scope: "memories" }` to `/api/cache/invalidate`.
- **PostgreSQL Materialized Views:** **None** (`mvs: []`).

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT drop `saved` memories when expired:** Even if `seen_date < today`, a memory with `saved = TRUE` must remain inside `saved_memories`.
- **Do NOT lose `otd-` priority:** `kind_priority = 0 if kind == "on_this_day" else 1` ensures On This Day always surfaces ahead of rotated events/people/years.
- **Do NOT use random shuffling without date seed:** Use `hashlib.sha256(f"{today_str}:{id}")` so SSR, refresh, and `/memories/[id]/preview` agree on the same daily set.
- **Do NOT filter `memory_interactions` without `encodeURIComponent(memoryId)`:** Memory IDs contain hyphens/dates/IDs; always URL-encode in API calls and Next.js routes.
- **Do NOT skip `p.is_locked = FALSE`** in any of the 4 candidate queries inside `get_memory_source_data`.

---

## 7. Extension Playbook & Source References

1. To add a new memory kind (e.g., `location`), add its SQL pool in `db.get_memory_source_data()`, build candidates in `memories.build_memories_collections()`, add the literal to `MemoryCollection["kind"]` in `frontend/src/types/face-search.ts`, and map its label/icon in `MemoriesClient.tsx`.
2. Note the filter tab list on `/memories` currently shows `All`, `Events`, `People`, `Years`, `Saved` (On This Day appears in `All`). Add `{ key: "on_this_day", label: "On This Day" }` if you want a dedicated tab.
3. Verify with `cd frontend && npm run lint && npx tsc --noEmit && bun x knip && npm run build` and `cd backend && uv run pytest -v`.

| File | Responsibility |
| :--- | :--- |
| [frontend/src/app/memories/(list)/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/memories/(list)/page.tsx) | SSR entrypoint fetching stats and memories |
| [frontend/src/app/memories/(list)/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/memories/(list)/loading.tsx) | Loading skeleton (`<MemoriesListSkeleton />`) |
| [frontend/src/components/MemoriesClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/MemoriesClient.tsx) | Shared client view for list, preview, and grid routes |
| [frontend/src/lib/memoriesService.ts](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/lib/memoriesService.ts) | SSR `React.cache` + `getGlobalCache("memories:data")` service |
| [backend/app/services/memories.py](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/services/memories.py) | Hero selection, burst spacing, SHA-256 daily rotation, expiry |
| [backend/app/services/culling.py:25-47](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/services/culling.py#L25-L47) | `score_photo_quality()` shared ranking formula |
| [backend/app/db.py:3455-3669](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/db.py#L3455-L3669) | `get_memory_source_data()` SQL candidate extraction |
| [backend/app/db.py:4189-4249](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/db.py#L4189-L4249) | `memory_interactions` CRUD methods |
| [backend/app/main.py:2506-2571](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L2506-L2571) | `/api/memories*` FastAPI routes and `memories_cache` |
