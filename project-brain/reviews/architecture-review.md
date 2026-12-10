# Architecture Review Checklist
- Layer separation respected (SSR services vs UI components vs FastAPI routes vs `db.py`).
- Types centralized in `src/types/`.
- No duplicate logic across routes/components.
- Graph/memory stays synchronized.
