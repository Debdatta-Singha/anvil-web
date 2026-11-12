#!/usr/bin/env bash
# Builds the site as strictly as it will be published, then runs every example against the sim: a page whose code
# no longer runs, or a link or reference that no longer resolves, fails here. An example under examples/hardware/ needs
# real drives, so it is only compiled.
set -euo pipefail
cd "$(dirname "$0")"

echo "== build"
uv run mkdocs build --quiet

for example in examples/*.py; do
    echo "== $example"
    uv run --no-sync python "$example"
done

echo "== examples/hardware (compiled only)"
uv run --no-sync python -m py_compile examples/hardware/*.py
