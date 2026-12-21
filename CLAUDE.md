# RaidHub API

Bun + Express + Zod REST API. Routes in `src/routes` are thin; SQL and logic live in `src/services`; external systems in `src/integrations`. Architecture notes: `../docs/architecture/api.md`.

## Verify loop

Run before every push, and after each change while iterating:

    bun run verify        # typecheck, lint, local tests
    bun test <path>       # one file while iterating

Tests need the local backing services once per machine: `bun run db:up` runs the shared script in the sibling `../infra` repo (`dev-stack/up.sh`; needs Docker running and the sibling `../Services` checkout). It starts Postgres, ClickHouse, RabbitMQ and Prometheus, then migrates and seeds. Test secrets default in `src/lib/test-env.ts`, which also fakes Bungie (a `fetch` interceptor for www.bungie.net) and R2 (a local HTTP server), so no API keys are needed. Do not add tests that call a live third-party service.

The MCP server in `mcp/` is a separate package with its own dependencies; `verify` checks it too. It only calls the public HTTP API, so keep it free of imports from `src/`.

After changing a route schema, run `bun docs` and commit `open-api/openapi.json`.

## Cloud verification

CI (`test.yml`, `static-checks.yml`) runs on pushes to `agent/**` branches and on PRs to `main`, so a pushed branch is verified without a PR. Check with `gh run list --branch <branch>` (needs the personal GitHub account, not the work one).

## Conventions

- Prettier: 4 spaces, no semicolons, double quotes. A pre-commit hook runs lint-staged.
- Handlers return `RaidHubRoute.ok(...)` or `RaidHubRoute.fail(code, err)`; declare every failure code in the route's `errors`.
- No new `patch`-style mocking of our own modules; mock only process boundaries (`amqplib`, network). Use `bun:test`.
- Comments only for non-obvious invariants, never for the change itself.

## Guard rails

Auth, admin routes, token signing, migrations and workflows are `human-only`: do not change them from an agent branch. Branches are `agent/<issue>-<slug>` and PRs are drafts with `Part of #<n>`.
