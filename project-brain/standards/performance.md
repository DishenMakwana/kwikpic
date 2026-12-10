# Performance Standards
- Paginate large timelines in SQL (`LIMIT/OFFSET`, `PAGE_SIZE = 100–200`).
- Use 1-hour global caches (`cacheRegistry.ts`) with explicit mutation invalidation (`invalidateCache`).
- Use `loading="lazy"`, `decoding="async"`, and `[content-visibility:auto]` on large photo grids.
- Run face/pose detection once per image (`detect_pose_map`) rather than per face crop.
