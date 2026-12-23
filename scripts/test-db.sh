#!/usr/bin/env bash
# Opt-in Postgres tests (*.pgtest.ts) against a throwaway container: own random loopback port,
# no volumes, removed on exit. Never touches the dev stack on 5432.
#
#   RAIDHUB_INFRA_DIR  infra checkout holding datastores/postgres (default: ../infra)
#   RAIDHUB_TEST_ALL   set to 1 to run every *.test.ts too, in the same process (one coverage report)
#   extra arguments    forwarded to bun test (for example --coverage)
set -euo pipefail

API_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INFRA_DIR="${RAIDHUB_INFRA_DIR:-$(cd "$API_DIR/../infra" && pwd)}"
PG_DIR="$INFRA_DIR/datastores/postgres"
NAME="raidhub-test-pg-$$"

docker info >/dev/null 2>&1 || { echo "Docker is not running"; exit 1; }
[ -d "$PG_DIR/migrations" ] || { echo "No migrations in $PG_DIR (set RAIDHUB_INFRA_DIR)"; exit 1; }

trap 'docker rm -f "$NAME" >/dev/null 2>&1 || true' EXIT
docker run -d --rm --name "$NAME" -p 127.0.0.1::5432 \
    -e POSTGRES_DB=raidhub -e POSTGRES_USER=dev -e POSTGRES_PASSWORD=password postgres:13 >/dev/null
PORT="$(docker port "$NAME" 5432/tcp | head -n1 | sed 's/.*://')"

for _ in $(seq 1 60); do
    docker exec "$NAME" pg_isready -U dev -d raidhub >/dev/null 2>&1 && break
    sleep 1
done
sleep 2

psql_in() { docker exec -i "$NAME" psql -v ON_ERROR_STOP=1 -q -U dev "$@"; }

psql_in -d postgres <"$PG_DIR/init/setup.sql"
for migration in "$PG_DIR"/migrations/*.sql; do
    awk '/-- \+goose Down/{exit} {print}' "$migration" | psql_in -d raidhub
done
bun "$API_DIR/scripts/seed-test-db.ts" "$PG_DIR/seeds/default.json" | psql_in -d raidhub
psql_in -d raidhub -c "ALTER DATABASE raidhub SET raidhub.throwaway = 'on'"

cd "$API_DIR"
PATTERNS=(-name '*.pgtest.ts')
[ -n "${RAIDHUB_TEST_ALL:-}" ] && PATTERNS+=(-o -name '*.test.ts')
FILES=()
while IFS= read -r file; do FILES+=("$file"); done < <(find ./src \( "${PATTERNS[@]}" \) | sort)

RAIDHUB_TEST_DB=throwaway POSTGRES_HOST=127.0.0.1 POSTGRES_PORT="$PORT" \
    bun test --timeout=20000 "$@" "${FILES[@]}"
