# Engineering Changelog

- **2026-12-09:** Initialized `project-brain/` runtime (`memory/features.md` in-depth feature specs); updated `README.md`; added `googlePhotosService.ts` parallel SSR + 1h cache; centralized `GooglePhotosSyncCardProps`; cleaned `knip` findings.
- **2026-12-08:** Added `/google-photos` (Google Picker API + Takeout Importer + isolated SSE progress + disconnect confirmation), `/people/[id]` SQL pagination + folder match filter + `loading.tsx`, `dev.sh` port cleanup, and `3×2`/`3×3` group avatars.
- **2026-12-07:** Added Lightbox Apple-style face strip with quality filtering (`det_score`, `size`, blur, frontal pose), `face_id` search/save, and `1h` crop caching.
