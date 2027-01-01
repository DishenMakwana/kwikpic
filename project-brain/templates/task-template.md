# Task Record Template

## TASK-YYYYMMDD-NN — <Task Title>

### Task Metadata
- **ID:** `TASK-YYYYMMDD-NN`
- **Date:** `YYYY-MM-DD`
- **Classification:** `feature | bugfix | refactor | performance | docs | chore`
- **Complexity:** `S | M | L`
- **Status:** `Completed | In Progress | Blocked | Deferred`
- **Commit(s):** `<short-sha>` (or `working-tree`)

### Goal
Concise statement of the user-facing problem or engineering objective.

### Scope & Changes
- **Files Changed:** List key created/modified/deleted paths.
- **Modules Changed:** Affected frontend routes/components/services and backend endpoints/services/tables.
- **Key Decisions & Behavior:** Concrete details, thresholds, endpoints, or schema changes introduced.

### Validation & Review
- **Checks Run:** Exact results for `npx tsc --noEmit`, `npm run lint`, `bun x knip`, `npm run build`, and `uv run pytest -v`.
- **Review Notes / Risks:** Follow-ups, known limitations, or cross-platform notes (macOS vs Windows).

### Knowledge Synchronization
- **Feature Docs Updated:** `project-brain/features/<slug>/README.md` (or `N/A`)
- **Page Docs Updated:** `project-brain/pages/<page>.md` (or `N/A`)
- **Memory Updated:** `project-brain/memory/*.md`
- **Tasks / Cache Updated:** `completed.md`, `changelog.md`, `feature-roadmap.md`, `cache/recent-context.md`
