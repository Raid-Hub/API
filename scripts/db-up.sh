#!/usr/bin/env bash
# Start the local backing services from the sibling Services checkout, then migrate and seed.
#
#   RAIDHUB_SERVICES_DIR  path to the Services checkout (default: ../Services)
set -euo pipefail

SERVICES_DIR="${RAIDHUB_SERVICES_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../Services" && pwd)}"

docker info >/dev/null 2>&1 || { echo "Docker is not running (open -a Docker)"; exit 1; }

cd "$SERVICES_DIR"
make env
docker compose --env-file .env up -d postgres clickhouse prometheus
# RabbitMQ is optional here: it fails to start when another broker already holds port 5672.
docker compose --env-file .env up -d rabbitmq || echo "rabbitmq not started (port 5672 in use?)"

for _ in $(seq 1 30); do
    docker compose --env-file .env exec -T postgres pg_isready -U dev -d raidhub >/dev/null 2>&1 && break
    sleep 2
done
for _ in $(seq 1 30); do
    curl -fsS http://localhost:8123/ping 2>/dev/null | grep -q Ok && break
    sleep 2
done

make migrate
make seed
