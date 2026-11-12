#!/usr/bin/env bash
# Runs the page from Vite, hot reloading, over an anvil-web from this checkout, from any directory. Arguments go to
# anvil-web, e.g. --sim-server 127.0.0.1:7447. anvil runs as last synced: `uv sync` in backend/ and rerun to take a new
# one.
set -euo pipefail

WEB_DIR="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
BACKEND_PORT="${ANVIL_WEB_PORT:-8026}"
# A developer sees a crash report retried within a minute, not the ten a customer's box waits.
export ANVIL_TELEMETRY_INTERVAL_S="${ANVIL_TELEMETRY_INTERVAL_S:-60}"
export ANVIL_WEB_BACKEND="http://127.0.0.1:${BACKEND_PORT}"

cleanup() {
    if [ -n "${BACKEND_PID:-}" ]; then
        kill "${BACKEND_PID}" 2>/dev/null || true
        wait "${BACKEND_PID}" 2>/dev/null || true
    fi
}
trap cleanup EXIT INT TERM

if [ ! -d "${WEB_DIR}/backend/.venv" ]; then
    echo "syncing the backend, once"
    uv sync --project "${WEB_DIR}/backend"
fi
echo "starting anvil-web on ${ANVIL_WEB_BACKEND}"
uv run --no-sync --project "${WEB_DIR}/backend" anvil-web serve --host 127.0.0.1 --port "${BACKEND_PORT}" "$@" &
BACKEND_PID=$!

echo "starting Vite"
# From inside the project, where Corepack finds the pnpm its package.json pins; from anywhere else it takes its own.
cd "${WEB_DIR}/frontend"
pnpm install --frozen-lockfile --silent
pnpm run dev
