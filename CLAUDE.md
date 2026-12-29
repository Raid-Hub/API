# RaidHub API

Bun + Express + Zod REST API. Routes in `src/routes` are thin; SQL and logic live in `src/services`; external systems in `src/integrations`. Architecture notes: `../docs/architecture/api.md`.

## Verify loop

Run before every push, and after each change while iterating:

    bun run verify        # typecheck, lint, local tests (no services)
    bun run test:stack    # tests that need Postgres, ClickHouse, RabbitMQ or Prometheus (*.stacktest.ts), on throwaway containers
    bun test <path>       # one file while iterating

`bun test` needs no backing services and cannot reach shared ones: the test preload points Postgres, ClickHouse, RabbitMQ and Prometheus at unresolvable hosts. Files that need a real engine are named `*.stacktest.ts` (not picked up by `bun test`) and run with `bun run test:stack`, which starts throwaway containers for all four on random loopback ports (image tags follow `infra/dev-stack/compose.yml`), migrates and seeds them from the sibling `../infra` checkout (`RAIDHUB_INFRA_DIR` to override), marks each as throwaway, and removes them afterwards. `RAIDHUB_TEST_ALL=1 bun run test:stack` runs every test through the throwaway stack in one process, which is what CI does. The preload (`src/lib/test-stack-guard.ts`) refuses any service that lacks its marker, is not on loopback, or sits on a dev default port (5432, 5433, 8123, 9000, 5672, 15672, 9090). Test secrets default in `src/lib/test-env.ts`, which also fakes Bungie (a `fetch` interceptor for www.bungie.net) and R2 (a local HTTP server), so no API keys are needed. Do not add tests that call a live third-party service.

`bun run db:up` starts the shared dev stack for running the API itself; no test reads from or writes to it.

After changing a route schema, run `bun docs` and commit `open-api/openapi.json`.

## Cloud verification

CI (`test.yml`, `static-checks.yml`) runs on every pushed branch except `main` and on PRs to `main`, so a pushed branch is verified without a PR. Check with `gh run list --branch <branch>` (needs the personal GitHub account, not the work one).

## Conventions

- Prettier: 4 spaces, no semicolons, double quotes. A pre-commit hook runs lint-staged.
- Handlers return `RaidHubRoute.ok(...)` or `RaidHubRoute.fail(code, err)`; declare every failure code in the route's `errors`.
- No new `patch`-style mocking of our own modules; mock only process boundaries (`amqplib`, network). Use `bun:test`.
- Responses are `no-store` unless the route adds `cacheControl`; add it only for data that is safe to reuse.
- Comments only for non-obvious invariants, never for the change itself.

## Guard rails

Migrations and workflows are `human-only`: do not change them from an agent branch. Auth, admin routes and token signing may change from an agent branch only when the owner asks, and the owner reviews and merges. Branches are `agent/<issue>-<slug>` and PRs are drafts with `Part of #<n>`.
