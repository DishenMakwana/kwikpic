# Performance Review Checklist
- Independent SSR/DB calls run via `Promise.all` / `asyncio.gather`.
- Large queries use SQL `LIMIT/OFFSET` pagination.
- Appropriate `CACHE_TTLS` / HTTP `Cache-Control` headers applied.
- No layout thrashing or unmemoized heavy computations in render.
