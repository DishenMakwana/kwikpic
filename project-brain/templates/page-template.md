# Page: [Page Name] (`/route-path`)

## 1. Route, Entrypoint & Implemented Features

- **Route:** `/route-path`
- **Page File:** `frontend/src/app/<route>/page.tsx` (`export const dynamic = "force-dynamic"`)
- **Loading Skeleton:** `frontend/src/app/<route>/loading.tsx` (`<PageSkeleton />`)
- **Owning Feature Doc:** [`project-brain/features/<slug>/README.md`](../features/<slug>/README.md)
- **URL Search Params:** List every query param read by `page.tsx` and synced by client components (exact names, allowed values, defaults).
- **Implemented Features:** Concise bullet list of every user-visible widget, control, filter, modal, and empty/error state on this page.

---

## 2. Data-to-UI Flow

```mermaid
flowchart LR
    URL["URL / Params"] --> SSR["page.tsx (Promise.all)"]
    SSR --> SVC["lib/*Service.ts (cache)"]
    SVC --> API["FastAPI /api/..."]
    API --> DB["PostgreSQL / Services"]
    DB --> API
    API --> SVC
    SVC --> UI["Client Component"]
    UI --> ACT["User Interaction / Mutation"]
    ACT --> INV["invalidateCache(...)"]
    INV --> SVC
```

---

## 3. Function-by-Function Deep Walkthroughs

Walk through every significant SSR helper, service function, client handler, hook, backend endpoint, and algorithm invoked by this page:

### `functionName(params)` (`path/to/file.ts` or `.py`)
- **Inputs & Defaults:** Exact parameter names, types, and fallback values.
- **Step-by-Step Logic / Calculation:** Exact formulas, sorting comparators, pagination offsets, thresholds, and branching rules.
- **Side Effects & Outputs:** Return shape, state updates, URL sync, or cache invalidation calls.

---

## 4. UI-to-Code Lineage Matrix

| UI Element / Control | Component / File | State / Handler | Backend Endpoint / Service |
| :--- | :--- | :--- | :--- |
| `<Control label>` | `frontend/src/components/...` | `handleAction` | `GET /api/...` |

---

## 5. State, URL Sync, Caching & MV Hooks

- **SSR Parallel Fetch:** Exact `Promise.all([...])` call in `page.tsx`.
- **Client / SSR Service Caches:** Exact `cacheRegistry` key names, `CACHE_TTLS.*` duration, and `BoundedMap` size limit.
- **URL Sync Strategy:** `window.history.replaceState` vs `<Link>` navigation (note any params intentionally excluded from SSR reloads).
- **Invalidation Hooks:** Which mutations call `invalidateCache(prefix, scope)` or `POST /api/cache/invalidate` and which backend caches clear.
- **Materialized Views:** None (`mvs: []` — KwikPic uses base PostgreSQL tables, precomputed relational tables like `person_photo_matches`, and RAM caches).

---

## 6. Business Logic Guardrails

- Negative constraints, invariants, and edge cases specific to this page (e.g., `is_locked = FALSE`, offline external storage handling, StrictMode ref guards, OS-specific path splitting with `/[/\\]/`, empty/loading/error boundaries).

---

## 7. Extension Playbook & Source References

- **How to Extend Safely:** Concrete checklist for adding a new filter, sort field, action, or control without breaking caching, types, or `knip`.
- **Verification:**
  ```bash
  cd frontend && npx tsc --noEmit && npm run lint && bun x knip
  cd ../backend && uv run pytest -v
  ```
- **Source References:**
  - `frontend/src/app/<route>/page.tsx`
  - `frontend/src/app/<route>/loading.tsx`
  - `frontend/src/components/<Client>.tsx`
  - `frontend/src/lib/<name>Service.ts`
  - `frontend/src/types/<types>.ts`
  - `backend/app/main.py`
  - `backend/app/services/<service>.py`
  - `backend/app/db.py`
