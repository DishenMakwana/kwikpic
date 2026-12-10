# Next.js Standards
- Parallelize SSR data fetches with `Promise.all([...])` in `app/**/page.tsx`.
- Provide `loading.tsx` skeletons on dynamic routes (`app/people/[id]/loading.tsx`).
- Use `window.history.replaceState` instead of `router.replace` for client-only query param updates on `force-dynamic` routes.
- Proxy long-running jobs via background endpoints + status polling/SSE (avoid >30s synchronous `/api/*` requests).
