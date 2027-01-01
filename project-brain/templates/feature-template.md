---
name: <feature-slug>
description: <1-2 sentence summary of what the feature does, plus explicit "Use when..." trigger conditions.>
status: Verified
routes:
  - /route-path
apis:
  - GET /api/example
tables:
  - example_table
mvs: []
last_verified: "YYYY-MM-DD"
---

# Feature: [Feature Name] (`<feature-slug>`)

## Scope & Boundaries

- **Use when:**
  - Explaining or modifying `<feature-slug>` behavior, API contracts, scoring/ranking logic, UI controls, or caching.
  - Debugging issues on `<routes>` or endpoints listed in frontmatter.
- **Do NOT use when:**
  - Changing unrelated features (link to the owning `project-brain/features/<other-slug>/README.md`).
  - Modifying global DB schema/migrations or shared infrastructure outside this feature's surface.

---

## A. Feature Overview & Page Docs

Concise summary of the user-facing problem, architecture, and entrypoints.

- **Page Docs:**
  - [`project-brain/pages/<page-doc>.md`](../../pages/<page-doc>.md) — deep route-by-route calculation, state, and UI lineage guide.

---

## B. Complete Functionality

- Bullet list of every user capability, filter, sort mode, batch action, background job, and empty/error state.
- Call out platform-specific behavior (macOS CoreML / Apple Vision / `sips` / `open -R` vs Windows ONNX / RapidOCR / `explorer /select`).

---

## C. Business Logic & Key Formulas

Document exact formulas, thresholds, precedence rules, and pseudocode using exact symbol names (no vague pronouns).

- Constants and default thresholds (cite exact module & variable names).
- Scoring/ranking/filtering equations.
- Tie-breaking, deduplication, and fallback precedence rules.

---

## D. End-to-End Execution Flow

```mermaid
sequenceDiagram
    participant U as User / Browser
    participant N as Next.js App Router
    participant S as SSR/Client Service Cache
    participant F as FastAPI (main.py)
    participant D as PostgreSQL / RAM Matrix

    U->>N: Navigate to /route
    N->>S: Promise.all([getLibraryStats(), ...])
    S->>F: GET /api/...
    F->>D: Query / score
    D-->>F: Rows / vectors
    F-->>S: JSON payload
    S-->>N: Cached DTO (TTL)
    N-->>U: Hydrated Client Component
```

---

## E. Key Types & Interfaces

Copy exact definitions from `frontend/src/types/*.ts`.

```typescript
// Source: frontend/src/types/<file>.ts
export interface ExampleDto {
  id: number;
}
```

---

## F. Frontend & Backend Implementation

- **App Router Pages & Loaders:** `frontend/src/app/<route>/page.tsx`, `loading.tsx`
- **Client Components & Hooks:** `frontend/src/components/...`, `frontend/src/hooks/...`
- **Service Cache Layer:** `frontend/src/lib/<name>Service.ts` (`React.cache` + `getGlobalCache`, invalidation hook in `frontend/src/lib/api.ts`)
- **Backend Route Handlers:** `backend/app/main.py` (`GET|POST|PATCH|DELETE /api/...`)
- **Backend Services & DB Methods:** `backend/app/services/<service>.py`, `backend/app/db.py`
- **In-Memory Caches & TTLs:** Exact cache names, locks, TTLs, and invalidation triggers.

---

## G. Database Structure & Materialized Views

> KwikPic uses **no PostgreSQL Materialized Views** (`mvs: []`). Performance relies on indexed base tables, precomputed relational tables (e.g., `person_photo_matches`), and bounded in-memory RAM/TTL caches.

- **Tables:** List table name, key columns, PK/FK/UNIQUE constraints, and cascade rules.
- **Indexes:** List exact index names, types (B-Tree, partial, GIN), and columns.
- **Precomputed / RAM Caches:** Describe any backend vector matrices, TTL dicts, or frontend `cacheRegistry` maps.

---

## H. Edge Cases, Guardrails & Verification

- **Guardrails & Negative Constraints:**
  - Always exclude locked photos (`is_locked = FALSE`).
  - Handle offline external volumes gracefully (`/Volumes/...` previews & `send2trash` skips).
  - Do not define `interface`/`type` inside `frontend/src/components/**`.
  - Keep URL parameter updates client-side (`window.history.replaceState`) on `force-dynamic` routes where appropriate.
- **Verification Commands:**
  ```bash
  cd frontend && npx tsc --noEmit && npm run lint && bun x knip
  cd ../backend && uv run pytest -v
  ```

---

## I. Source Code References

| File | Responsibility |
| :--- | :--- |
| `frontend/src/app/<route>/page.tsx` | SSR entrypoint & parallel `Promise.all` fetch |
| `frontend/src/lib/<name>Service.ts` | `React.cache` + `getGlobalCache` service layer |
| `frontend/src/components/<Component>.tsx` | Primary interactive UI component |
| `frontend/src/types/<types>.ts` | Centralized TypeScript interfaces & DTOs |
| `backend/app/main.py` | FastAPI route handlers & cache coordination |
| `backend/app/services/<service>.py` | Core domain logic / ML inference / scoring |
| `backend/app/db.py` | PostgreSQL schema, queries & RAM caches |
| `backend/tests/test_<feature>.py` | Automated pytest verification suite |
