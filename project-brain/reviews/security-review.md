# Security Review Checklist
- SQL Injection: all queries parameterized.
- XSS: no `dangerouslySetInnerHTML`.
- Secret Exposure: no hardcoded tokens/keys.
- Path/Input Validation: sanitized file paths and OAuth `state` checks.
- Dependency Risks: `knip` clean, minimal dependencies.
