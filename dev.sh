#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

cleanup() {
  echo ""
  echo "Shutting down kwikpic..."
  kill "${BACKEND_PID:-0}" "${FRONTEND_PID:-0}" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "Freeing port 8000 if in use ..."
lsof -ti :8000 | xargs kill -9 2>/dev/null || true

echo "Clearing backend Python caches ..."
find "$ROOT_DIR/backend" -path "$ROOT_DIR/backend/.venv" -prune -o -type d -name "__pycache__" -exec rm -rf {} +
rm -rf "$ROOT_DIR/backend/.pytest_cache"

echo "Starting FastAPI backend on http://127.0.0.1:8000 ..."
(
  cd "$ROOT_DIR/backend"
  uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
) &
BACKEND_PID=$!

FRONTEND_PORT="3002"
if [[ -f "$ROOT_DIR/frontend/.env" ]]; then
  # shellcheck disable=SC1091
  set -a
  source "$ROOT_DIR/frontend/.env"
  set +a
  FRONTEND_PORT="${PORT:-3002}"
fi

echo "Freeing port ${FRONTEND_PORT} if in use ..."
lsof -ti :"$FRONTEND_PORT" | xargs kill -9 2>/dev/null || true

echo "Clearing frontend/.next cache ..."
rm -rf "$ROOT_DIR/frontend/.next"

echo "Starting Next.js 16.5.0 frontend on http://localhost:${FRONTEND_PORT} ..."
(
  cd "$ROOT_DIR/frontend"
  npm run dev -- --port "$FRONTEND_PORT"
) &
FRONTEND_PID=$!

wait
