#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
VERSIONS_FILE="${ROOT_DIR}/.github/raidhub-stack-versions.env"
CHECKOUT_DIR="${RAIDHUB_CHECKOUT_DIR:-${ROOT_DIR}/.stack}"
INFRA_DIR="${CHECKOUT_DIR}/infra"
SERVICES_DIR="${CHECKOUT_DIR}/Services"

set -a
source "${VERSIONS_FILE}"
set +a

checkout_pinned() {
    local repo="$1" commit="$2" dir="$3"
    if [[ ! "${commit}" =~ ^[0-9a-f]{40}$ ]]; then
        echo "${repo} commit must be a full 40-character hash, got '${commit}'"
        exit 1
    fi
    echo "Checking out ${repo}@${commit}"
    rm -rf "${dir}"
    git init -q "${dir}"
    git -C "${dir}" remote add origin "https://github.com/${repo}.git"
    git -C "${dir}" fetch -q --depth=1 origin "${commit}"
    git -C "${dir}" checkout -q --detach FETCH_HEAD
}

checkout_pinned "${RAIDHUB_INFRA_REPO}" "${RAIDHUB_INFRA_COMMIT}" "${INFRA_DIR}"
checkout_pinned "${RAIDHUB_SERVICES_REPO}" "${RAIDHUB_SERVICES_COMMIT}" "${SERVICES_DIR}"

if ! command -v goose >/dev/null; then
    curl -fsSL -o /tmp/goose https://github.com/pressly/goose/releases/download/v3.30.2/goose_linux_x86_64
    echo "82d5818c1f33a28396822ce6bbaa18d05ee1c4591ed4b2257a2395743f2d12b5  /tmp/goose" | sha256sum -c -
    sudo install /tmp/goose /usr/local/bin/goose
fi

RAIDHUB_SERVICES_DIR="${SERVICES_DIR}" bash "${INFRA_DIR}/dev-stack/up.sh"

echo "Waiting for RabbitMQ API..."
for _ in $(seq 1 60); do
    curl -fsS -u "dev:password" "http://localhost:${RABBITMQ_UI_PORT:-15672}/api/overview" >/dev/null 2>&1 && exit 0
    sleep 2
done
echo "RabbitMQ API did not become ready in time"
exit 1
