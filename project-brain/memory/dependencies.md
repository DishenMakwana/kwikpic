# Dependencies & Environment

## Backend (`backend/pyproject.toml`, Python `>=3.12,<3.13`)
- **API & Config:** `fastapi>=0.115.0`, `uvicorn[standard]>=0.32.0`, `python-multipart>=0.012`, `pydantic-settings>=2.6.0`
- **Database:** `psycopg[binary]>=3.2.0`, `psycopg-pool>=3.2.0`
- **AI / Vision / Imaging:** `insightface>=0.7.3`, `onnxruntime>=1.19.0`, `opencv-python-headless>=4.10.0`, `numpy>=1.26.4,<3.0`, `pillow>=11.0.0`, `pillow-heif>=0.20.0`, `scikit-image<0.26`, `tokenizers>=0.20.0`, `huggingface-hub>=0.26.0`
- **OS / Trash Utilities:** `send2trash>=2.2.0`
- **Platform-Gated OCR:**
  - macOS (`; sys_platform == 'darwin'`): `pyobjc-framework-vision>=13.1`, `pyobjc-framework-quartz>=13.1`
  - Windows / Linux (`; sys_platform != 'darwin'`): `rapidocr-onnxruntime>=1.4.0`
- **Dev / Test:** `pytest>=8.3.0`, `httpx2>=0.1.0`

## Frontend (`frontend/package.json`)
- **Core:** `next` (`^16.5.0`), `react` (`^19.0.0`), `react-dom` (`^19.0.0`)
- **UI & Mapping:** `framer-motion` (`^14.14.0`), `lucide-react` (`^0.468.0`), `maplibre-gl` (`^6.21.0`, Carto Dark Matter GL style + `/maplibre-gl-worker.mjs`)
- **Dev / Tooling:** `typescript` (`^5.7.0`), `tailwindcss` (`^4.0.0`), `@tailwindcss/postcss` (`^4.0.0`), `eslint` (`^9.39.5`), `eslint-config-next` (`^16.5.0`), `prettier` (`^3.10.1`), `@types/node` (`^22.0.0`), `@types/react` (`^19.0.0`), `@types/react-dom` (`^19.0.0`)
- **Static Checks:** `npx tsc --noEmit`, `npm run lint`, `bun x knip`, `npm run build`

## Environment Variables (`backend/.env`)
- `DATABASE_URL` / `KWIKPIC_DATABASE_URL` — PostgreSQL connection string (default `postgresql://postgres:root1234@127.0.0.1:5432/postgres?schema=kwikpic`)
- `DB_SCHEMA` / `KWIKPIC_DB_SCHEMA` — target schema (default `kwikpic`)
- Optional Google Photos Picker OAuth: `KWIKPIC_GOOGLE_CLIENT_ID`, `KWIKPIC_GOOGLE_CLIENT_SECRET`, `KWIKPIC_GOOGLE_PHOTOS_DIR`
- Optional Frontend SSR override: `BACKEND_URL` (default `http://127.0.0.1:8000`)
