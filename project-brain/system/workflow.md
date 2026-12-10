# Execution Lifecycle

```text
Receive Prompt
   ↓
Retrieve Context (Graph + Cache + Relevant Memory)
   ↓
Planning
   ↓
Execution
   ↓
Static Validation (pytest / tsc / eslint / knip)
   ↓
AI Review (Confidence Score >= 90)
   ↓
Knowledge Synchronization (Incremental Memory + Task History)
   ↓
Response
```

No implementation logic should exist inside this file.
