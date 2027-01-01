# Page: Person Timeline (`/people/[id]`)

## 1. Route, Entrypoint & Implemented Features

- **Route:** `/people/[id]`
- **Page File:** `frontend/src/app/people/[id]/page.tsx` (`export const dynamic = "force-dynamic"`)
- **Loading Skeleton:** `frontend/src/app/people/[id]/loading.tsx` (inline route skeleton matching header card + 3 timeline rows)
- **Owning Feature Doc:** [`project-brain/features/people-and-clustering/README.md`](../features/people-and-clustering/README.md)
- **URL Search Params:**

| Param | Allowed Values | Default | SSR Read? | Writer |
| :--- | :--- | :--- | :--- | :--- |
| `order` | `desc` \| `asc` | `desc` | Yes | `window.history.replaceState` on mount (if missing) & `handleToggleOrder` |
| `folder` | Positive integer (`/^\d+$/`) | `null` | Yes | `window.history.replaceState` via `handleFolderChange` |
| `only` | `1` \| `true` (exclusive solo/group filter) | `false` | Yes | `window.history.replaceState` (`only=1` or deleted) via `handleToggleOnly` |

- **Implemented Features:**
  - Person/Group header card with avatar (`GET /api/people/{id}/avatar?v={updated_at}`), inline **Rename** (`Enter`/`Escape`), total photo count, reference photo count, and back link to `/people`.
  - **Add Reference** button (single people only, hidden for groups) uploading an additional portrait (`POST /api/people/{id}/references`) to average face embeddings and improve recall.
  - **Re-run Matching** button (`POST /api/people/{id}/recompute`) saving the current threshold and recomputing `person_photo_matches` across all indexed photos (or each member person for a group).
  - Similarity **Threshold** slider (`0.25`–`0.75`, step `0.02`, with `−`/`+` buttons).
  - Searchable **All Folders** dropdown populated with **person-specific folder match counts** (`get_person_folder_counts`).
  - **Exclusive `only` filter toggle:** labeled **"Only `<Name>`"** for individuals (`p.face_count = 1`, solo shots only) or **"Only Group"** for groups (`p.face_count = len(member_ids)`, no extra people in frame).
  - **Face Boxes** visibility toggle (`showBoxes`, default `false`) and **Newest ↓ / Oldest ↑** date order toggle.
  - Date-grouped `PhotoTimelineView` (`PAGE_SIZE = 100`, `IntersectionObserver` `rootMargin: "600px"` + "Load more" button).
  - Selection dock (`SelectionDock`): Select All, Favorite/Unfavorite, Add to Album, Download ZIP (`POST /api/photos/download-zip`), Delete to Trash (`POST /api/photos/bulk-delete` via `send2trash`).
  - Full-screen `PhotoLightbox` with delete callback decrementing `total`.

---

## 2. End-to-End Data-to-UI Flow

```mermaid
sequenceDiagram
    participant U as Browser (/people/[id])
    participant SSR as app/people/[id]/page.tsx
    participant PS as lib/peopleService.ts
    participant API as FastAPI GET /api/people/{id}
    participant DB as PostgreSQL (person_photo_matches)

    U->>SSR: GET /people/7?order=desc&folder=3&only=1
    par Parallel SSR
        SSR->>API: GET /api/stats (via statsService)
        SSR->>PS: getPersonTimelineData(7, undefined, "desc", { folderId: 3, only: true })
    end
    PS->>API: GET /api/people/7?order=desc&limit=100&offset=0&folder_id=3&only=true
    API->>DB: get_person(7) -> effective_threshold
    par Parallel DB Queries
        API->>DB: get_person_timeline_page(7, thresh, order, 100, 0, folder_id=3, only_selected=True)
        API->>DB: get_person_folder_counts(7, thresh, only_selected=True)
    end
    DB-->>API: (matches[], total, has_more) + folders[]
    API-->>PS: PersonTimelineResponse
    SSR-->>U: PersonTimelineClient(personId=7, initialOnly=true, ...)

    Note over U,DB: URL updates use window.history.replaceState (no SSR round-trip)
```

---

## 3. Function-by-Function Deep Walkthroughs

### `PersonTimelinePage({ params, searchParams })` (`frontend/src/app/people/[id]/page.tsx`)
- **Logic:** Reads `id`, `order` (`"asc"` \| `"desc"`), `folder` (`/^\d+$/`), and `only` (`sp.only === "1" || sp.only === "true"`). Runs `Promise.all([getLibraryStats(), getPersonTimelineData(personId, undefined, order, { folderId, only })])`.

### `db.get_person_timeline_page(person_id, min_similarity, order, limit, offset, folder_id, only_selected)` (`backend/app/db.py`)
- **Input Variables:**

| Variable | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `person_id` | `int` | required | Person or group ID |
| `min_similarity` | `float` | `0.40` | Cosine match cutoff (`person.default_threshold` from API) |
| `order` | `str` | `"desc"` | `"asc"` or `"desc"` on `p.taken_at NULLS LAST, p.id` |
| `limit` / `offset` | `int` | `100` / `0` | SQL pagination window |
| `folder_id` | `int \| None` | `None` | Optional `p.folder_id` filter |
| `only_selected` | `bool` | `False` | Exclusive solo/group filter from URL `?only=1\|true` |

- **Step-by-Step SQL Logic:**
  1. Looks up `member_ids = self.get_group_member_ids(person_id)`.
  2. **Group Path (`member_ids` non-empty):**
     - Requires `m.person_id = ANY(member_ids) AND m.similarity >= min_similarity AND p.is_locked = FALSE`.
     - If `only_selected`: adds `AND p.face_count = len(member_ids)`.
     - Groups by `m.photo_id` with `HAVING COUNT(DISTINCT m.person_id) = len(member_ids)` so every member appears.
  3. **Individual Path (`member_ids` empty):**
     - Requires `m.person_id = person_id AND m.similarity >= min_similarity AND p.is_locked = FALSE`.
     - If `only_selected`: adds `AND p.face_count = 1`.
  4. Fetches full photo + face match rows for `page_ids`, deduplicates multiple face occurrences per photo into `bboxes[]` and `matched_faces[]`, and records the highest similarity as `similarity` and `bbox`.

### `db.get_person_folder_counts(person_id, min_similarity, only_selected)` (`backend/app/db.py`)
- Computes per-folder match counts honoring `only_selected` and `p.is_locked = FALSE`, ordered by `photo_count DESC, sf.id ASC`.
- **Important Note:** In the solo branch (`else`) of `get_person_folder_counts` in live `db.py` (line 1906), `only_solo_clause` (`AND p.face_count = 1`) is interpolated into SQL without binding a parameter (it is a literal `1`). In the group branch, `len(member_ids)` is bound as `%s`.

### `_recompute_single_person(pid, min_similarity)` (`backend/app/main.py`)
- **Logic:**
  1. If `reference_count <= 1`, attempts to re-extract the embedding from the padded `320x320` avatar (`ImageOps.expand` with gray border `max(size) // 2` so SCRFD has face context) and saves via `db.update_person_embedding`.
  2. Calls `db.clear_person_matches(pid)`.
  3. Scores against `db.load_all_face_records()` and upserts all matches `>= effective_thresh`.
  4. For groups, iterates `_recompute_single_person` over every `mid` in `member_ids`.

---

## 4. UI-to-Code Lineage Matrix

| UI Element / Control | Component | DTO Field | Calculating Function | Raw DB / API Source |
| :--- | :--- | :--- | :--- | :--- |
| Avatar, name, photo/ref count | `PersonTimelineClient.tsx` | `person.{id,name,updated_at,reference_count}`, `total` | `db.get_person()`, `get_person_timeline_page()` | `GET /api/people/{id}`, `/avatar` |
| Inline rename | `PersonTimelineClient.tsx` | `draftName` | `handleSaveRename()` -> `renamePerson()` | `PATCH /api/people/{id}` |
| Add Reference button | `PersonTimelineClient.tsx` | file upload | `handleAddReference()` -> `addPersonReference()` | `POST /api/people/{id}/references` |
| Re-run Matching button | `PersonTimelineClient.tsx` | `effectiveThreshold` | `handleRecompute()` -> `_recompute_single_person()` | `POST /api/people/{id}/recompute` |
| Threshold slider (`0.25`–`0.75`) | `PersonTimelineClient.tsx` | `threshold` | Client state -> `fetchPersonTimeline` | `GET /api/people/{id}?threshold=...` |
| Folder dropdown & counts | `PersonTimelineClient.tsx` | `folders[]` (`id`, `display_name`, `photo_count`) | `db.get_person_folder_counts()` | `GET /api/people/{id}` |
| Exclusive `only` toggle | `PersonTimelineClient.tsx` | URL `only` (`1`/`true`) | `p.face_count = 1` or `= len(member_ids)` | `GET /api/people/{id}?only=true` |
| Face Boxes & Order toggles | `PersonTimelineClient.tsx` | `showBoxes`, URL `order` | Client overlay / SQL `ORDER BY` | `GET /api/people/{id}?order=...` |
| Date-grouped photo grid | `PhotoTimelineView.tsx` | `matches[]` (`bboxes`, `similarity`, `is_favorite`) | `db.get_person_timeline_page()` | `GET /api/thumbnails/{id}` |
| SelectionDock | `SelectionDock.tsx` | `selectedIds` | `usePhotoActions` | `POST /api/photos/favorite`, `/download-zip`, `/bulk-delete` |
| Lightbox | `PhotoLightbox.tsx` | `lightboxIndex` | `onDeletePhoto` decrements `total` | `GET /api/images/{id}` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **URL Params:** `order`, `folder`, `only` (`1` \| `true`).
- **URL Sync Strategy:** Intentionally uses **`window.history.replaceState`** (NOT `router.replace`) to update `order`, `folder`, and `only` without triggering redundant Next.js SSR re-executions.
- **In-Component Cache:** `timelineCacheRef` (`Map<string, PersonTimelineResponse>`) keyed by `${personId}:${threshold ?? "default"}:${sortOrder}:${selectedFolderId ?? "all"}:${onlySelected ? "only" : "all"}`.
- **`getGlobalCache` Buckets (`peopleService.ts`):**
  - `personTimeline:data`, `personTimeline:inFlight` (`BoundedMap`, max `200`, TTL `CACHE_TTLS.personTimelineMs` = 1h; wrapped in `React.cache`).
  - Key: `person_${personId}_${threshold ?? "default"}_${order}_${limit}_${offset}_${folderId ?? "all"}_${only ? "only" : "all"}`.
- **`invalidateCache` Triggers:** `recomputePersonMatches`, `addPersonReference`, `renamePerson`, `togglePersonPin`, `deletePerson` all invoke `invalidateCache("people:", "people")`.
- **PostgreSQL Materialized Views:** **None.** KwikPic has **no** PostgreSQL Materialized Views (`mvs: []`). Timeline queries read the precomputed `person_photo_matches` table indexed by `idx_ppm_person_sim_photo (person_id, similarity DESC, photo_id)`.

---

## 6. Business Logic Guardrails (What NOT to Do)

- **Do NOT** use `router.replace` for `order`/`folder`/`only` changes on `/people/[id]` — use `window.history.replaceState` to prevent SSR double-fetches.
- **Do NOT** drop `onlySelected` from `timelineKey`, `peopleService.ts` cache key, or `get_person_folder_counts` — otherwise solo counts/pages collide with all-photos cache entries.
- **Do NOT** display **Add Reference** for group people (`member_ids.length > 0`).
- **Do NOT** re-extract from the tight `320x320` avatar when `reference_count > 1` (that would overwrite the multi-reference averaged embedding!).
- **Guardrail Note:** In `PersonTimelineClient.tsx`, `handleAddReference` currently calls `fetchPersonTimeline` without passing `onlySelected` as the 7th arg — if modifying it, keep `onlySelected` in sync.

---

## 7. Extension Playbook & Source References

**Adding a new filter (e.g., `favorites_only`) to Person Timeline:**
1. Add parameter to `GET /api/people/{person_id}` (`backend/app/main.py`), `db.get_person_timeline_page`, and `db.get_person_folder_counts` (`backend/app/db.py`).
2. Add parameter to `getPersonTimelineData` (`frontend/src/lib/peopleService.ts`, including its cache key!) and `fetchPersonTimeline` (`frontend/src/lib/api.ts`).
3. Parse in `frontend/src/app/people/[id]/page.tsx`, sync via `window.history.replaceState` in `PersonTimelineClient.tsx`, and include in `timelineKey`.
4. Verify:
   ```bash
   cd frontend && npx tsc --noEmit && npm run lint && bun x knip
   cd ../backend && uv run pytest -v
   ```

| File | Responsibility |
| :--- | :--- |
| `frontend/src/app/people/[id]/page.tsx` | SSR entrypoint reading `id`, `order`, `folder`, `only` |
| `frontend/src/app/people/[id]/loading.tsx` | Inline route skeleton |
| `frontend/src/components/PersonTimelineClient.tsx` | Header, threshold, folder dropdown, `only` toggle, Face Boxes, timeline, dock, lightbox |
| `frontend/src/lib/peopleService.ts` | `getPersonTimelineData` (`React.cache` + `personTimeline:data`, 1h TTL) |
| `frontend/src/lib/api.ts` | `fetchPersonTimeline`, `recomputePersonMatches`, `addPersonReference`, `renamePerson` |
| `backend/app/main.py` | `GET /api/people/{id}`, `POST /api/people/{id}/recompute`, `/references`, `PATCH /api/people/{id}` |
| `backend/app/db.py` | `get_person_timeline_page`, `get_person_folder_counts`, `get_person`, `get_group_member_ids` |
