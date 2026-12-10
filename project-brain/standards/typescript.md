# TypeScript Standards
- Strict mode (`npx tsc --noEmit` must pass with 0 errors).
- All component props and API DTOs live in `src/types/`.
- Never export unused types (`bun x knip` must report 0 issues).
- All imports at top level of file.
