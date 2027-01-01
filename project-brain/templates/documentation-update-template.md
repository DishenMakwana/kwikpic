# Documentation Update Template

## Trigger
What changed in the codebase or repository that requires documentation updates (e.g., new route, modified API contract, schema migration, algorithm/threshold change, dependency update, or periodic audit)?

- **Date:** `YYYY-MM-DD`
- **Triggering Commit / PR:** `<sha or description>`
- **Owner / Task ID:** `TASK-YYYYMMDD-NN`

## Affected Documentation Checklist
- [ ] `AGENTS.md` — commands, hard rules, knowledge base links
- [ ] `README.md` — user-facing setup & feature overview
- [ ] `project-brain/features/index.md` — master 15-feature table, routes, APIs, tables, `last_verified`
- [ ] `project-brain/features/<slug>/README.md` — affected feature spec(s) (Sections A–I + YAML frontmatter)
- [ ] `project-brain/pages/<page>.md` — affected deep page doc(s)
- [ ] `project-brain/memory/overview.md` & `architecture.md` — system layout & runtime flow
- [ ] `project-brain/memory/backend.md` & `frontend.md` — module & component inventories
- [ ] `project-brain/memory/api.md` & `database.md` — endpoint contracts, tables, indexes
- [ ] `project-brain/memory/features.md` & `routing.md` — route matrix, skeletons, SSR calls, URL params
- [ ] `project-brain/memory/dependencies.md` & `patterns.md` — packages, env vars, conventions
- [ ] `project-brain/tasks/completed.md`, `changelog.md`, `feature-roadmap.md` — shipped history
- [ ] `project-brain/cache/recent-context.md` — high-level repo snapshot

## Accuracy Verification
- [ ] Every API path, HTTP method, query param, and request/response field verified against `backend/app/main.py`.
- [ ] Every table, column, index, and dropped column verified against `backend/app/db.py`.
- [ ] Every route, `loading.tsx` skeleton, `Promise.all` SSR call, and URL param verified against `frontend/src/app/**/page.tsx`.
- [ ] Every formula, constant, and threshold verified against `backend/app/services/*.py` and `backend/app/config.py`.
- [ ] Every dependency and version verified against `backend/pyproject.toml` and `frontend/package.json`.
- [ ] Every internal markdown link resolves to an existing file (no stale absolute paths).
- [ ] `memory/*.md` files stay concise (`< 300` lines; `api.md < 500` lines).
