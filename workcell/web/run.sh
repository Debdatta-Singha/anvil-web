#!/usr/bin/env bash
# Builds the page and runs anvil-web from this checkout, from any directory. Arguments go to anvil-web, e.g. --port 8001.
set -euo pipefail

WEB_DIR="$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")"
# A developer sees a crash report retried within a minute, not the ten a customer's box waits.
export ANVIL_TELEMETRY_INTERVAL_S="${ANVIL_TELEMETRY_INTERVAL_S:-60}"

echo "building the page"
# From inside the project, where Corepack finds the pnpm its package.json pins; from anywhere else it takes its own.
(cd "${WEB_DIR}/frontend" && pnpm install --frozen-lockfile --silent && pnpm run --silent build)
echo "starting anvil-web"
exec uv run --project "${WEB_DIR}/backend" anvil-web serve "$@"
