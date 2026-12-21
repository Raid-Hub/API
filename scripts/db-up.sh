#!/usr/bin/env bash
# Start the local Postgres from the sibling Services checkout, migrate and seed it.
set -euo pipefail

SERVICES_DIR="${RAIDHUB_SERVICES_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../Services" && pwd)}"

docker info >/dev/null 2>&1 || { echo "Docker is not running (open -a Docker)"; exit 1; }

cd "$SERVICES_DIR"
make env
docker compose --env-file .env up -d postgres

for _ in $(seq 1 30); do
    docker compose --env-file .env exec -T postgres pg_isready -U dev -d raidhub >/dev/null 2>&1 && break
    sleep 2
done

# make migrate also runs ClickHouse migrations, which need that container; Postgres is migrated first.
make migrate || echo "migrate reported errors (ClickHouse is not started by this script)"
make seed
