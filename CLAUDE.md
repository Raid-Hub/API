# RaidHub API

Bun + Express + Zod REST API. Routes in `src/routes` are thin; SQL and logic live in `src/services`; external systems in `src/integrations`. Architecture notes: `../docs/architecture/api.md`.

## Verify loop

Run before every push, and after each change while iterating:

    bun run verify        # typecheck, lint, local tests (no Postgres)
    bun run test:db       # Postgres tests (*.pgtest.ts) against a throwaway container
    bun test <path>       # one file while iterating

`bun test` never connects to Postgres: the test preload points `POSTGRES_HOST` at an unresolvable host, so a test that needs a real database fails loudly instead of touching the dev one. Files that need a real engine are named `*.pgtest.ts` (not picked up by `bun test`) and run with `bun run test:db`, which starts a throwaway Postgres container on a random loopback port, migrates and seeds it from the sibling `../infra` checkout (`RAIDHUB_INFRA_DIR` to override), marks it `raidhub.throwaway=on`, and removes it afterwards. The preload refuses any database without that marker and any run on port 5432 or 5433. Test secrets default in `src/lib/test-env.ts`, which also fakes Bungie (a `fetch` interceptor for www.bungie.net) and R2 (a local HTTP server), so no API keys are needed. Do not add tests that call a live third-party service.

Some tests still need ClickHouse or RabbitMQ from `bun run db:up` (needs Docker running, goose, and the sibling `../infra` and `../Services` checkouts).

After changing a route schema, run `bun docs` and commit `open-api/openapi.json`.

## Cloud verification

CI (`test.yml`, `static-checks.yml`) runs on every pushed branch except `main` and on PRs to `main`, so a pushed branch is verified without a PR. Check with `gh run list --branch <branch>` (needs the personal GitHub account, not the work one).

## Conventions

- Prettier: 4 spaces, no semicolons, double quotes. A pre-commit hook runs lint-staged.
- Handlers return `RaidHubRoute.ok(...)` or `RaidHubRoute.fail(code, err)`; declare every failure code in the route's `errors`.
- No new `patch`-style mocking of our own modules; mock only process boundaries (`amqplib`, network). Use `bun:test`.
- Comments only for non-obvious invariants, never for the change itself.

## Guard rails

Auth, admin routes, token signing, migrations and workflows are `human-only`: do not change them from an agent branch. Branches are `agent/<issue>-<slug>` and PRs are drafts with `Part of #<n>`.
