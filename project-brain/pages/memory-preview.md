# Page Doc: Memory Story Preview (`/memories/[id]/preview`)

> **Parent Feature:** [Memories (`memories`)](../features/memories/README.md) · **Last Verified:** 2026-12-29

---

## 1. Route, Entrypoint & Implemented Features

| Property | Value |
| :--- | :--- |
| **URL Route** | `/memories/[id]/preview` |
| **Entrypoint File** | [frontend/src/app/memories/[id]/preview/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/memories/[id]/preview/page.tsx) |
| **Dynamic Mode** | `export const dynamic = "force-dynamic";` |
| **Loading Skeleton** | [frontend/src/app/memories/[id]/preview/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/memories/[id]/preview/loading.tsx) -> `<MemoryPreviewSkeleton />` |
| **Route Param** | `id` (decoded via `decodeURIComponent(id)`) |
| **Primary Client View** | [MemoriesClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/MemoriesClient.tsx) (`initialView="preview"`) -> [MemoryStoryModal.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/MemoryStoryModal.tsx) |
| **SSR Parallel Fetch** | `Promise.all([params, getLibraryStats().catch(() => null), getMemoriesData().catch(() => null)])` |

**Concrete Implemented Features:**
- Full-screen Google Photos–style story player (`bg-[#131314]`, `fixed inset-0 z-50`).
- Auto-advancing slideshow timer (`SLIDE_DURATION_MS = 5000`, `TICK_MS = 50`) with interactive segmented progress bars (click any segment to jump).
- Automatic mark-as-seen call (`POST /api/memories/{id}/seen`) fired once per memory ID via `markedSeenRef` on mount/selection.
- Symmetric **Previous** and **Up next** adjacent memory peek cards on `xl` screens (`router.replace` to keep Back button returning straight to `/memories`).
- Auto-advances from the last photo of the current memory into `nextMemory` if available, else loops back to slide `0`.
- Keyboard shortcuts: `Escape` (close to `/memories`), `ArrowRight` (next), `ArrowLeft` (prev), `Space` (play/pause).
- Inline bookmark save toggle (`onToggleSaved`), photo favorite toggle (`onToggleFavorite`), direct full-resolution download link (`fullImageUrl`), and automatic WebP preview -> JPEG thumbnail fallback on image load error (`useThumbFallback`).
- Bottom-center white chevron pill (`onViewGrid`) routing to `/memories/[id]` photo grid.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
sequenceDiagram
  participant Browser
  participant SSR as memories/[id]/preview/page.tsx
  participant MemSvc as memoriesService.getMemoriesData
  participant API as FastAPI /api/memories*
  participant DB as PostgreSQL
  participant Modal as MemoryStoryModal.tsx

  Browser->>SSR: GET /memories/event-2026-12-01-3/preview
  par Parallel SSR await
    SSR->>SSR: await params (decodeURIComponent)
    SSR->>API: statsService.getLibraryStats()
    SSR->>MemSvc: getMemoriesData()
  end
  MemSvc->>API: GET /api/memories (if cache miss)
  API->>DB: get_memory_source_data + get_memory_interactions
  SSR-->>Browser: Hydrated MemoriesClient (initialView="preview")
  Browser->>Modal: Render current slide (previewImageUrl, fallback thumbnailUrl)
  Modal->>API: POST /api/memories/{id}/seen (once via markedSeenRef)
  API->>DB: UPSERT memory_interactions.seen_date = today
  API->>API: Clear memories_cache
  Note over Modal: Every 50ms advances elapsedMs up to 5000ms -> goNext()
```

---

## 3. Function-by-Function Deep Walkthroughs

### 3.1 `MemoryPreviewPage` (SSR Loader)
- **Source & Signature:** [frontend/src/app/memories/[id]/preview/page.tsx:8](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/memories/[id]/preview/page.tsx#L8)
- Runs `Promise.all([params, getLibraryStats().catch(() => null), getMemoriesData().catch(() => null)])` so awaiting `params` does **not** serialize behind or block the backend fetches.
- Passes `initialMemoryId={decodeURIComponent(id)}` and `initialView="preview"` to `<MemoriesClient />`.

### 3.2 `MemoryStoryModal` Timer, Navigation & Fallback
- **Source & Signature:** [frontend/src/components/MemoryStoryModal.tsx:20](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/MemoryStoryModal.tsx#L20)
- **Inputs:** `memory`, `prevMemory`, `nextMemory`, `onSelectMemory`, `onViewGrid`, `onClose`, `onToggleFavorite`, `onToggleSaved`.
- **Constants:**
  - `SLIDE_DURATION_MS = 5000` (5 seconds per slide)
  - `TICK_MS = 50` (20 Hz progress bar update)
- **Step-by-Step Logic:**
  1. Resets `index = 0`, `elapsedMs = 0`, `playing = true`, `useThumbFallback = false` whenever `memory?.id` changes.
  2. `currentProgressPct = Math.min(100, Math.round((elapsedMs / 5000) * 100))`.
  3. On `next >= SLIDE_DURATION_MS` (or `ArrowRight` / click right arrow): resets timer & fallback; if at last slide and `nextMemory` exists, calls `onSelectMemory(nextMemory)`; otherwise loops to `0`.
  4. On `<img>` `onError`: switches `src` from `previewImageUrl(photo_id)` (`/api/images/{id}?prefer_preview=true`) to `thumbnailUrl(photo_id)` (`/api/thumbnails/{id}`).
- **Return / Render Mapping:**

| State / Prop | UI Element |
| :--- | :--- |
| `memory.title` | Top-left header label |
| `currentProgressPct` | Active bar width inside segmented top track |
| `index + 1 / photos.length` | Top-center numeric counter |
| `prevMemory`, `nextMemory` | Left/right `xl` peek cards |
| `current.taken_at` | Top-left localized date overlay (falls back to `filename`) |
| `current.is_favorite` | Amber filled star button |
| `memory.saved` | Top-right emerald bookmark button |

### 3.3 `markMemorySeen` & `db.mark_memory_seen`
- **Frontend:** [frontend/src/components/MemoriesClient.tsx:107](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/MemoriesClient.tsx#L107) invokes `markMemorySeen(selectedMemory.id)` guarded by `markedSeenRef.current.has(...)`.
- **Backend:** [backend/app/main.py:2548](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L2548) -> [backend/app/db.py:4206](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/db.py#L4206).
- Upserts `memory_interactions (memory_id, seen_date, saved, dismissed, updated_at)` with `ON CONFLICT (memory_id) DO UPDATE SET seen_date = excluded.seen_date, updated_at = excluded.updated_at` — **preserving** existing `saved` and `dismissed` flags!

---

## 4. UI-to-Code Lineage Matrix

| Visible UI Element | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Top bar title | `MemoryStoryModal` | `memory.title` | `build_memories_collections` | `GET /api/memories` |
| Segmented progress bars | `MemoryStoryModal` | `photos[]`, `elapsedMs` | `setInterval(TICK_MS=50)` | Client timer + `memory.photos` |
| Save bookmark pill | `MemoryStoryModal` | `memory.saved` | `handleToggleSaved` -> `toggleMemorySaved` | `POST /api/memories/{id}/save` |
| Previous / Up next peek cards | `MemoryStoryModal` | `memories[idx-1]`, `memories[idx+1]` | `MemoriesClient` index lookup | `GET /api/memories` |
| Main stage image | `MemoryStoryModal` | `current.photo_id` | `previewImageUrl` -> fallback `thumbnailUrl` | `GET /api/images/{id}?prefer_preview=true` |
| Date overlay | `MemoryStoryModal` | `current.taken_at` / `filename` | `toLocaleDateString` | `photos.taken_at` / `mtime` |
| Favorite star button | `MemoryStoryModal` | `current.is_favorite` | `handleToggleFavorite` | `PATCH /api/photos/{id}/favorite` |
| Download button | `MemoryStoryModal` | `current.photo_id`, `filename` | `fullImageUrl` | `GET /api/images/{id}` |
| Bottom grid pill | `MemoryStoryModal` | `memory.id` | `router.push("/memories/${id}")` | Navigates to grid route |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** Dynamic segment `[id]` decoded with `decodeURIComponent`.
- **History Strategy:** Adjacent memory transitions use `router.replace("/memories/${id}/preview")` so pressing Back returns directly to `/memories`.
- **Caches:**
  - Client `fetchMemories` uses `CACHE_TTLS.memoriesMs = 600_000 ms` (10 min).
  - SSR `getMemoriesData` in `memoriesService.ts` checks `CACHE_TTLS.statsIdleMs = 3_600_000 ms` (1 hour) in `getGlobalCache("memories:data")`.
  - Marking seen calls `invalidateCache("memories:", "memories")`, clearing client cache and `POST /api/cache/invalidate` (`{ scope: "memories" }`).
  - Backend `memories_cache` is cleared synchronously inside `/seen`, `/save`, and `/dismiss`.
- **Note on `loadMemories` when `initialView === "preview"`:** Skips calling `fetchStats()` client-side since no `<Sidebar />` is rendered in preview mode.
- **PostgreSQL Materialized Views:** **None** (`mvs: []`).

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT use `router.push` for Previous / Up next memory transitions:** Keep `router.replace` so stepping through 5 stories does not trap the user in 5 history entries.
- **Do NOT overwrite `saved` or `dismissed` inside `mark_memory_seen`:** The `ON CONFLICT DO UPDATE` clause must only update `seen_date` and `updated_at`.
- **Do NOT serialize `await params` before `getMemoriesData()`:** Keep `Promise.all([params, getLibraryStats(), getMemoriesData()])`.
- **Do NOT omit `markedSeenRef`:** Prevents duplicate `POST /seen` calls under React Strict Mode double-mount.
- **Do NOT forget `useThumbFallback`:** Offline external-drive photos without previews should fall back to `/api/thumbnails/{id}` instead of showing a broken image icon.

---

## 7. Extension Playbook & Source References

1. To add keyboard shortcut `S` for saving or `F` for favoriting a slide, extend the `onKeyDown` listener inside `MemoryStoryModal.tsx`.
2. To add a "Dismiss / Hide Memory" button, wire `POST /api/memories/{memory_id}/dismiss` (backend route already exists at `main.py:2565`) into `api.ts` and `MemoryStoryModal.tsx`.
3. Verify with `cd frontend && npm run lint && npx tsc --noEmit && bun x knip && npm run build` and `cd backend && uv run pytest -v`.

| File | Responsibility |
| :--- | :--- |
| [frontend/src/app/memories/[id]/preview/page.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/memories/[id]/preview/page.tsx) | SSR entrypoint awaiting `params`, `getLibraryStats`, `getMemoriesData` in parallel |
| [frontend/src/app/memories/[id]/preview/loading.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/app/memories/[id]/preview/loading.tsx) | Dedicated dark-stage loading skeleton |
| [frontend/src/components/MemoryPreviewSkeleton.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/MemoryPreviewSkeleton.tsx) | Skeleton matching story player top bar, peek cards, and main frame |
| [frontend/src/components/MemoryStoryModal.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/MemoryStoryModal.tsx) | 5s auto-advancing story player, keyboard controls, peek navigation |
| [frontend/src/components/MemoriesClient.tsx](file:///Users/dishen/Documents/dishen/project/kwikpic/frontend/src/components/MemoriesClient.tsx) | Host client orchestrating `markedSeenRef`, save/favorite updates, routing |
| [backend/app/main.py:2548-2570](file:///Users/dishen/Documents/dishen/project/kwikpic/backend/app/main.py#L2548-L2570) | `/seen`, `/save`, `/dismiss` endpoints clearing `memories_cache` |
