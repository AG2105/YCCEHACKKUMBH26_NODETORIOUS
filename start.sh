#!/usr/bin/env bash
set -Eeuo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

PIDS=()
NAMES=()

cleanup() {
  local exit_code=$?
  trap - EXIT INT TERM

  echo
  echo "Stopping project services..."
  for pid in "${PIDS[@]}"; do
    kill -TERM "$pid" 2>/dev/null || true
  done
  for pid in "${PIDS[@]}"; do
    wait "$pid" 2>/dev/null || true
  done

  exit "$exit_code"
}

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

fail() {
  echo "start.sh: $*" >&2
  exit 1
}

require_command() {
  command -v "$1" >/dev/null 2>&1 || fail "Required command not found: $1"
}

require_command node
require_command npm

[[ -d "$ROOT_DIR/frontend/node_modules" ]] \
  || fail "Frontend dependencies are missing. Run: npm --prefix frontend install"
[[ -d "$ROOT_DIR/backend/node_modules" ]] \
  || fail "Backend dependencies are missing. Run: npm --prefix backend install"

if [[ ! -f "$ROOT_DIR/backend/.env" ]] \
  && { [[ -z "${MONGODB_URI:-}" ]] || [[ -z "${JWT_SECRET:-}" ]]; }; then
  fail "Configure backend/.env with MONGODB_URI and JWT_SECRET, or export both variables before starting."
fi

if [[ -z "${ML_PYTHON:-}" \
  && ! -x "$ROOT_DIR/ml/.venv/bin/python" \
  && ! -x "$ROOT_DIR/ml/.venv/Scripts/python.exe" ]] \
  && ! command -v python3 >/dev/null 2>&1 \
  && ! command -v python >/dev/null 2>&1; then
  fail "Python was not found. Create ml/.venv or set ML_PYTHON."
fi

PORT="${PORT:-5000}"
FRONTEND_PORT="${FRONTEND_PORT:-5173}"
FRONTEND_HOST="${FRONTEND_HOST:-127.0.0.1}"
ML_SCIENTIFIC_PORT="${ML_SCIENTIFIC_PORT:-8001}"
ML_CLONAL_PORT="${ML_CLONAL_PORT:-8002}"

export PORT ML_SCIENTIFIC_PORT ML_CLONAL_PORT
export SIGNATURE_ML_SERVICE_URL="${SIGNATURE_ML_SERVICE_URL:-http://127.0.0.1:${ML_SCIENTIFIC_PORT}}"
export CLONAL_ML_SERVICE_URL="${CLONAL_ML_SERVICE_URL:-http://127.0.0.1:${ML_CLONAL_PORT}}"
export VITE_API_PROXY_TARGET="${VITE_API_PROXY_TARGET:-http://127.0.0.1:${PORT}}"

start_service() {
  local name="$1"
  shift
  "$@" &
  local pid=$!
  PIDS+=("$pid")
  NAMES+=("$name")
  echo "Started $name (PID $pid)."
}

start_service "scientific and clonal ML services" \
  npm --prefix "$ROOT_DIR/backend" run ml
start_service "backend API and analysis worker" \
  npm --prefix "$ROOT_DIR/backend" run dev
start_service "frontend" \
  npm --prefix "$ROOT_DIR/frontend" run dev -- \
    --host "$FRONTEND_HOST" --port "$FRONTEND_PORT" --strictPort

echo
echo "Project services are starting:"
echo "  Frontend:       http://${FRONTEND_HOST}:${FRONTEND_PORT}"
echo "  Backend API:    http://127.0.0.1:${PORT}/api/v1"
echo "  Scientific ML:  ${SIGNATURE_ML_SERVICE_URL}"
echo "  Clonal ML:      ${CLONAL_ML_SERVICE_URL}"
echo
echo "MongoDB must already be running and reachable via backend/.env."
echo "Press Ctrl+C to stop all services."

while true; do
  for index in "${!PIDS[@]}"; do
    pid="${PIDS[$index]}"
    if ! kill -0 "$pid" 2>/dev/null; then
      status=0
      wait "$pid" || status=$?
      echo "${NAMES[$index]} exited unexpectedly (status $status)." >&2
      if [[ "$status" -eq 0 ]]; then
        status=1
      fi
      exit "$status"
    fi
  done
  sleep 1
done
