# Page Doc: Memory Photo Grid (`/memories/[id]`)

> **Parent Feature:** [Memories (`memories`)](../features/memories/README.md) · **Last Verified:** 2026-12-29

---

## 1. Route, Entrypoint & Implemented Features

| Property | Value |
| :--- | :--- |
| **URL Route** | `/memories/[id]` |
| **Entrypoint File** | [frontend/src/app/memories/[id]/(grid)/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/memories/[id]/(grid)/page.tsx) |
| **Dynamic Mode** | `export const dynamic = "force-dynamic";` |
| **Loading Skeleton** | [frontend/src/app/memories/[id]/(grid)/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/memories/[id]/(grid)/loading.tsx) -> `<MemoryDetailSkeleton />` (`PageSkeletons.tsx`) |
| **Route Param** | `id` (decoded via `decodeURIComponent(id)`) |
| **Primary Client View** | [MemoriesClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/MemoriesClient.tsx) (default `initialView = "grid"`) |
| **SSR Parallel Fetch** | Awaits `params`, then `Promise.all([getLibraryStats().catch(() => null), getMemoriesData().catch(() => null)])` |

**Concrete Implemented Features:**
- Full chronological grid view of all hero shots selected for a single memory (`selectedMemory.photos`).
- Back navigation link to `/memories` and **Play Story** CTA routing to `/memories/[id]/preview` with immediate `<MemoryPreviewSkeleton />` transition state.
- Flat ungrouped gallery layout (`<PhotoTimelineView groupByDate={false} showBoxes={false} showSimilarity={false} showFavoriteToggle />`).
- Inline per-photo favorite toggle (`PATCH /api/photos/{id}/favorite`) updating local memory state immediately.
- Full-resolution `<PhotoLightbox />` on photo click (`showSimilarity={false}`).
- Graceful "Memory not found" empty state if `id` is absent from both `memories` and `savedMemories`.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
flowchart LR
  subgraph PG["PostgreSQL (kwikpic schema)"]
    PHOTOS["photos (is_locked = FALSE)"]
    FACES["faces"]
    INTER["memory_interactions"]
  end

  subgraph BE["FastAPI Backend"]
    MEM_API["GET /api/memories"]
    FAV_API["PATCH /api/photos/{id}/favorite"]
    CACHE["memories_cache"]
  end

  subgraph SSR["Next.js SSR (memories/[id]/(grid)/page.tsx)"]
    STATS["statsService.getLibraryStats()"]
    MEM_SVC["memoriesService.getMemoriesData()"]
  end

  subgraph UI["Client Components"]
    CLIENT["MemoriesClient.tsx (initialView='grid')"]
    GRID["PhotoTimelineView (groupByDate=false)"]
    LB["PhotoLightbox"]
  end

  PHOTOS --> MEM_API
  FACES --> MEM_API
  INTER --> MEM_API
  MEM_API --> CACHE
  MEM_API --> MEM_SVC --> CLIENT
  STATS --> CLIENT
  CLIENT -->|"selectedMemory.photos"| GRID -->|"onSelectMatch"| LB
  GRID -->|"onToggleFavorite"| FAV_API
```

---

## 3. Function-by-Function Deep Walkthroughs

### 3.1 `selectedMemory` Lookup (`MemoriesClient.tsx`)
- **Source:** [frontend/src/components/MemoriesClient.tsx:96](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/MemoriesClient.tsx#L96)
- Searches `memories` (daily pool) first, falling back to `savedMemories` so bookmarked memories whose daily rotation expired remain accessible at `/memories/[id]`.
- Note: Unlike `/memories/[id]/preview`, opening `/memories/[id]` directly does **not** trigger `POST /api/memories/{id}/seen`.

### 3.2 `handleToggleFavorite`
- **Source:** [frontend/src/components/MemoriesClient.tsx:140](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/MemoriesClient.tsx#L140)
- Optimistically updates `is_favorite` across `memories[].photos[]` and invokes `togglePhotoFavorite(photoId, nextFav)` (`PATCH /api/photos/{id}/favorite`), which triggers `invalidateCache("photos:", "photos")`.
- Note: Live code currently updates `memories` state (not `savedMemories` state) on favorite toggle — keep in mind if extending saved-memory favorite sync.

### 3.3 `MemoryDetailPage` (SSR Loader)
- **Source:** [frontend/src/app/memories/[id]/(grid)/page.tsx:8](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/memories/[id]/(grid)/page.tsx#L8)
- Awaits `params`, fetches stats and memories in parallel via `Promise.all`, and renders `<MemoriesClient initialStats={initialStats} initialMemories={initialMemories} initialMemoryId={decodeURIComponent(id)} />`.

---

## 4. UI-to-Code Lineage Matrix

| Visible UI Element | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Memory title | `MemoriesClient` | `selectedMemory.title` | `build_memories_collections` | `GET /api/memories` |
| Subtitle & hero count | `MemoriesClient` | `selectedMemory.subtitle`, `photo_count` | `pick_diverse_hero_shots` | `GET /api/memories` |
| Play Story button | `MemoriesClient` | `selectedMemory.id` | `openMemoryPreview()` | Navigates to `/memories/[id]/preview` |
| Photo grid tiles | `PhotoTimelineView` | `selectedMemory.photos[]` | `pick_diverse_hero_shots` (sorted oldest -> newest) | `photos` + `faces` (`is_locked=FALSE`) |
| Favorite star icon | `PhotoTimelineView` | `photo.is_favorite` | `handleToggleFavorite` | `PATCH /api/photos/{id}/favorite` |
| Lightbox viewer | `PhotoLightbox` | `selectedMemory.photos[lightboxIndex]` | `setLightboxIndex(idx)` | `GET /api/images/{id}` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** `[id]` dynamic segment decoded via `decodeURIComponent`.
- **Caches:**
  - SSR `getMemoriesData()` in `memoriesService.ts` caches in `getGlobalCache("memories:data")` with `CACHE_TTLS.statsIdleMs` (`3_600_000 ms` / 1 hour).
  - Client fallback `fetchMemories(false)` caches `"memories:daily"` with `CACHE_TTLS.memoriesMs` (`600_000 ms` / 10 min).
  - Backend `memories_cache` keyed by `(current_year, target_month, target_day)`.
- **Invalidation:** Favorite toggle calls `invalidateCache("photos:", "photos")`, which clears `memoriesService` (`invalidateMemoriesCache()`).
- **PostgreSQL Materialized Views:** **None** (`mvs: []`).

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT look up `initialMemoryId` only in `memories`:** Always fall back to `savedMemories` so bookmarked memories keep working after daily expiry.
- **Do NOT re-enable `groupByDate={true}` carelessly:** Memory hero pools span either a single day (`event`) or multiple years (`on_this_day` / `person`), and are intentionally ordered chronologically for story playback.
- **Do NOT fire `markMemorySeen` on grid mount unless intentionally changing expiry behavior:** Currently only `/memories/[id]/preview` marks a memory seen.

---

## 7. Extension Playbook & Source References

1. To add multi-select bulk actions (e.g., Add to Album or Open in Studio), wire `usePhotoActions` + `<SelectionDock />` into the grid branch of `MemoriesClient.tsx` and pass `selectable` to `<PhotoTimelineView />`.
2. To mirror favorite toggles inside saved memories immediately, also map over `setSavedMemories` inside `handleToggleFavorite`.
3. Verify with `cd frontend && npm run lint && npx tsc --noEmit && bun x knip && npm run build`.

| File | Responsibility |
| :--- | :--- |
| [frontend/src/app/memories/[id]/(grid)/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/memories/[id]/(grid)/page.tsx) | SSR entrypoint for memory photo grid |
| [frontend/src/app/memories/[id]/(grid)/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/memories/[id]/(grid)/loading.tsx) | Route loading boundary rendering `<MemoryDetailSkeleton />` |
| [frontend/src/components/MemoriesClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/MemoriesClient.tsx) | Renders grid branch when `initialMemoryId` is set and `initialView !== "preview"` |
| [frontend/src/components/PhotoTimelineView.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/PhotoTimelineView.tsx) | Reusable photo grid component |
| [frontend/src/lib/memoriesService.ts](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/lib/memoriesService.ts) | SSR cache service |
| [backend/app/services/memories.py](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/services/memories.py) | Hero shot selection & chronological ordering |
