# React Standards
- Memoize expensive layout/grouping (`useMemo`) and callbacks (`useCallback`).
- Guard async `useEffect` calls against React StrictMode double-invocation (`cancelled` / ref guards).
- Keep components single-purpose; reuse shared modals (`ConfirmDeleteModal`) and timeline views (`PhotoTimelineView`).
