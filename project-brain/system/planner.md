# Planner Specification

## Responsibilities
1. **Prompt Decomposition** — Break the request into atomic, verifiable steps.
2. **Complexity Estimation** — Classify as Low (1–2 files), Medium (3–6 files), or High (cross-layer / schema / multi-service).
3. **Risk Assessment** — Identify breaking API changes, DB migrations, cache invalidation, and UI regressions.
4. **Task Classification** — Feature, Bugfix, Performance, Refactor, or Documentation.
5. **Review Requirements** — Specify which `standards/` and `reviews/` checklists apply.
6. **Rollback Strategy** — Define how to revert cleanly if validation or runtime behavior fails.

## Output Fields
- Goal
- Affected Modules
- Execution Order
- Estimated Complexity
- Risk Analysis
- Testing Strategy
- Rollback Strategy
- Estimated Files
