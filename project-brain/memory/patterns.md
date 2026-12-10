# Engineering Patterns

- **Centralized Types:** All component prop interfaces and shared DTOs belong in `frontend/src/types/` (`components.ts`, `face-search.ts`, `cache.ts`), never inline in `src/components/`.
- **Top-Level Imports:** All `import` statements stay at the top of files.
- **No Duplicate SSR Fetches on `force-dynamic` Routes:** Use `window.history.replaceState` for URL query param syncing (`?order=`, `?folder=`) inside client components instead of `router.replace`.
- **SQL Pagination:** Paginate large timelines in Postgres (`LIMIT/OFFSET` + `COUNT(DISTINCT photo_id)`) before building response dicts.
- **1-Hour Caching:** Use `cacheRegistry.ts` (`CACHE_TTLS.* = 3_600_000`) in SSR services + `invalidateCache(...)` on mutations.
- **Destructive Confirmations:** Reuse `<ConfirmDeleteModal>` for all delete/disconnect actions.
- **Dead Code:** Keep `bun x knip`, `npx tsc --noEmit`, `npm run lint`, and `pytest` at zero errors/issues.
