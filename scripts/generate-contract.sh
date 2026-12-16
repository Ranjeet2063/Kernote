#!/usr/bin/env bash
# Regenerate the OpenAPI contract from Rust and the typed Angular client from it.
# Usage: ./scripts/generate-contract.sh
set -euo pipefail

cd "$(dirname "$0")/.."

tmp="$(mktemp)"
trap 'rm -f "$tmp"' EXIT

cargo run -q -p kernote-server -- --print-openapi > "$tmp"
python3 -m json.tool "$tmp" > /dev/null
mv "$tmp" openapi.json

(cd web && npm run generate:api)
echo "Updated openapi.json and web/src/app/core/api.types.ts"
