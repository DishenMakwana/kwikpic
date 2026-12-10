# Dependencies & Environment

## Backend (`backend/pyproject.toml`)
- `fastapi`, `uvicorn[standard]`, `pydantic-settings`
- `psycopg[binary]`, `psycopg-pool`
- `insightface`, `onnxruntime`, `opencv-python`, `numpy`, `pillow`, `pillow-heif`
- `pytest`, `httpx` (dev/test)

## Frontend (`frontend/package.json`)
- `next` (`16.5.0`), `react` (`19`), `react-dom` (`19`)
- `framer-motion`, `lucide-react`, `tailwindcss` (`4`)
- Dev: `typescript`, `eslint`, `eslint-config-next`, `prettier`

## Environment Variables (`backend/.env`)
- `DATABASE_URL`, `DB_SCHEMA`
- Optional Google Picker OAuth: `KWIKPIC_GOOGLE_CLIENT_ID`, `KWIKPIC_GOOGLE_CLIENT_SECRET`
