#!/usr/bin/env bash
# Runs the tests that need real backing services (*.stacktest.ts, plus every *.test.ts when
# RAIDHUB_TEST_ALL=1) against throwaway Postgres, ClickHouse, RabbitMQ and Prometheus containers:
# random loopback ports, no volumes, removed on exit. Never touches the dev stack.
#
#   RAIDHUB_INFRA_DIR  infra checkout holding datastores/ (default: ../infra)
#   RAIDHUB_TEST_ALL   set to 1 to run every *.test.ts too, in the same process (one coverage report)
#   extra arguments    forwarded to bun test (for example --coverage)
#
# Image tags follow infra/dev-stack/compose.yml.
set -euo pipefail

API_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INFRA_DIR="${RAIDHUB_INFRA_DIR:-$(cd "$API_DIR/../infra" && pwd)}"
PG_DIR="$INFRA_DIR/datastores/postgres"
CH_DIR="$INFRA_DIR/datastores/clickhouse"
SUFFIX="$$"
NAMES=()

docker info >/dev/null 2>&1 || { echo "Docker is not running"; exit 1; }
[ -d "$PG_DIR/migrations" ] && [ -d "$CH_DIR/migrations" ] || { echo "No datastores in $INFRA_DIR (set RAIDHUB_INFRA_DIR)"; exit 1; }

NETWORK="raidhub-test-net-$SUFFIX"
trap 'for n in "${NAMES[@]}"; do docker rm -f "$n" >/dev/null 2>&1 || true; done; docker network rm "$NETWORK" >/dev/null 2>&1 || true' EXIT
docker network create "$NETWORK" >/dev/null

host_port() { docker port "$1" "$2/tcp" | head -n1 | sed 's/.*://'; }
wait_for() { for _ in $(seq 1 90); do "$@" >/dev/null 2>&1 && return 0; sleep 1; done; echo "timed out: $*"; return 1; }
up_to_goose_down() { awk '/-- \+goose Down/{exit} {print}' "$1"; }

PG="raidhub-test-pg-$SUFFIX"; CH="raidhub-test-ch-$SUFFIX"; MQ="raidhub-test-mq-$SUFFIX"; PM="raidhub-test-prom-$SUFFIX"
NAMES=("$PG" "$CH" "$MQ" "$PM")

# ClickHouse reaches Postgres through the "postgres" host name in its named collection.
docker run -d --rm --name "$PG" --network "$NETWORK" --network-alias postgres -p 127.0.0.1::5432 \
    -e POSTGRES_DB=raidhub -e POSTGRES_USER=dev -e POSTGRES_PASSWORD=password postgres:13 >/dev/null

docker create --rm --name "$CH" --network "$NETWORK" -p 127.0.0.1::8123 \
    -e CLICKHOUSE_USER=default -e CLICKHOUSE_PASSWORD= -e CLICKHOUSE_DB=default \
    clickhouse/clickhouse-server:24.9.1 >/dev/null
docker cp "$CH_DIR/named_collections.xml" "$CH:/etc/clickhouse-server/config.d/named_collections.xml"
docker cp "$CH_DIR/users.xml" "$CH:/etc/clickhouse-server/users.d/users.xml"
docker start "$CH" >/dev/null

docker run -d --rm --name "$MQ" -p 127.0.0.1::5672 -p 127.0.0.1::15672 \
    -e RABBITMQ_DEFAULT_USER=dev -e RABBITMQ_DEFAULT_PASS=password rabbitmq:3.13-management >/dev/null

docker run -d --rm --name "$PM" -p 127.0.0.1::9090 prom/prometheus \
    --config.file=/etc/prometheus/prometheus.yml --storage.tsdb.path=/prometheus \
    --web.external-url=http://raidhub-throwaway.invalid/ >/dev/null

wait_for docker exec "$PG" pg_isready -U dev -d raidhub
sleep 2
psql_in() { docker exec -i "$PG" psql -v ON_ERROR_STOP=1 -q -U dev "$@"; }
psql_in -d postgres <"$PG_DIR/init/setup.sql"
for migration in "$PG_DIR"/migrations/*.sql; do
    up_to_goose_down "$migration" | psql_in -d raidhub
done
bun "$API_DIR/scripts/seed-test-db.ts" "$PG_DIR/seeds/default.json" | psql_in -d raidhub
psql_in -d raidhub -c "ALTER DATABASE raidhub SET raidhub.throwaway = 'on'"

wait_for docker exec "$CH" clickhouse-client --query "SELECT 1"
for migration in "$CH_DIR"/migrations/*.sql; do
    up_to_goose_down "$migration" | docker exec -i "$CH" clickhouse-client --multiquery
done
docker exec "$CH" clickhouse-client --query "CREATE DATABASE raidhub_throwaway"

wait_for docker exec "$MQ" rabbitmq-diagnostics -q ping
docker exec "$MQ" rabbitmqctl -q set_global_parameter raidhub_throwaway '"on"'

PROM_PORT="$(host_port "$PM" 9090)"
wait_for curl -fsS "http://127.0.0.1:$PROM_PORT/-/ready"

cd "$API_DIR"
PATTERNS=(-name '*.stacktest.ts')
[ -n "${RAIDHUB_TEST_ALL:-}" ] && PATTERNS+=(-o -name '*.test.ts')
FILES=()
while IFS= read -r file; do FILES+=("$file"); done < <(find ./src \( "${PATTERNS[@]}" \) | sort)

RAIDHUB_TEST_STACK=throwaway \
POSTGRES_HOST=127.0.0.1 POSTGRES_PORT="$(host_port "$PG" 5432)" \
CLICKHOUSE_URL="http://127.0.0.1:$(host_port "$CH" 8123)" \
RABBITMQ_HOST=127.0.0.1 RABBITMQ_PORT="$(host_port "$MQ" 5672)" \
RABBITMQ_MANAGEMENT_PORT="$(host_port "$MQ" 15672)" \
RABBITMQ_USER=dev RABBITMQ_PASSWORD=password RABBIT_API_USER=dev RABBIT_API_PASSWORD=password \
PROMETHEUS_HOST=127.0.0.1 PROMETHEUS_HTTP_PORT="$PROM_PORT" \
    bun test --timeout=20000 "$@" "${FILES[@]}"
