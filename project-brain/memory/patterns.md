# Engineering Patterns

- **Centralized Types:** All component prop interfaces and shared DTOs belong in `frontend/src/types/` (`best-shots.ts`, `cache.ts`, `components.ts`, `explore.ts`, `face-search.ts`, `insights.ts`, `studio.ts`), never inline in `frontend/src/components/**`.
- **Top-Level Imports Only:** Keep all `import` statements at the top of files. Only exceptions: `next/dynamic(() => import(...))` in `PlacesClient.tsx` for MapLibre GL SSR avoidance, and OS-guarded `try/except` in `backend/app/services/utilities.py`.
- **Parallel SSR & Paired Skeletons:** Every `app/**/page.tsx` runs `Promise.all([...])` for initial SSR data and pairs with a matching `loading.tsx` skeleton.
- **No Duplicate SSR Fetches on `force-dynamic` Routes:** Use `window.history.replaceState` for interactive URL query param syncing (`?order=`, `?folder=`, `?photo=`) inside client components instead of `router.replace`.
- **SQL Pagination First:** Paginate large timelines in PostgreSQL (`LIMIT/OFFSET` + `COUNT(DISTINCT photo_id)`) before constructing JSON dicts.
- **Tiered Global Caching:** Use `cacheRegistry.ts` + `data/cache.ts` (`statsActiveMs = 3_000`, `memoriesMs = 600_000`, idle caches `= 3_600_000`, `staleGraceMs = 7_200_000`) in `frontend/src/lib/*Service.ts` and call `invalidateCache(prefix, scope)` in `api.ts` on mutations.
- **Locked Photo Guard:** Filter `is_locked = FALSE` in every database query.
- **Safe Trash Deletion:** Use `send2trash` and skip offline external files (`/Volumes/...`) rather than deleting missing entries or failing the batch.
- **Cross-Platform Paths:** Always split displayed paths on `/[/\\]/` in frontend helpers; gate macOS-only tools (`sips`, `open -R`, Apple Vision) by `sys.platform == "darwin"`.
- **Destructive Confirmations:** Reuse `<ConfirmDeleteModal>` for all delete/disconnect actions.
- **Zero Dead Code:** Keep `bun x knip`, `npx tsc --noEmit`, `npm run lint`, `npm run build`, and `uv run pytest -v` at zero errors/issues.
