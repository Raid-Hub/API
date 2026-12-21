#!/usr/bin/env bash
# Run every test that works with only the local Postgres. Tests listed in
# scripts/external-tests.txt need Bungie, R2, ClickHouse, RabbitMQ or Prometheus and run in CI.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

files=$(find src -name '*.test.ts' | sort | grep -v -x -F -f scripts/external-tests.txt)
# shellcheck disable=SC2086
bun test --bail=5 --timeout=20000 "$@" $files
