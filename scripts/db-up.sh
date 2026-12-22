#!/usr/bin/env bash
# Start the local backing services from the sibling infra checkout, then migrate and seed.
#
#   RAIDHUB_INFRA_DIR     path to the infra checkout (default: ../infra)
#   RAIDHUB_SERVICES_DIR  path to the Services checkout, used for its seed tool (default: ../Services)
set -euo pipefail

INFRA_DIR="${RAIDHUB_INFRA_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../infra" && pwd)}"

exec bash "$INFRA_DIR/dev-stack/up.sh"
