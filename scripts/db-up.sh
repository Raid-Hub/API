#!/usr/bin/env bash
# The local dev stack lives in the infra repo so API, Services and Discord share it.
set -euo pipefail

INFRA_SCRIPT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)/infra/dev-stack/up.sh"

if [[ ! -x "$INFRA_SCRIPT" ]]; then
    echo "Missing $INFRA_SCRIPT. Clone Raid-Hub/infra next to this repo and check out a branch that has dev-stack/."
    exit 1
fi

exec "$INFRA_SCRIPT"
