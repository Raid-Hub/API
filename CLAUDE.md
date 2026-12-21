# RaidHub API

Bun + Express + Zod REST API. Routes in `src/routes` are thin; SQL and logic live in `src/services`; external systems in `src/integrations`. Architecture notes: `../docs/architecture/api.md`.

## Verify loop

Run before every push, and after each change while iterating:

    bun run verify        # typecheck, lint, local tests
    bun test <path>       # one file while iterating

Tests that touch Postgres need the local stack once per machine: `bun run db:up` (needs Docker running and the sibling `../Services` checkout). Test secrets and DB credentials default in `src/lib/test-env.ts`. Without a database those tests fail on connect, not on assertions. Tests listed in `scripts/external-tests.txt` need Bungie, R2, ClickHouse, RabbitMQ or Prometheus; `verify` skips them and CI runs them. Add a file to that list when a new test needs one of those services.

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
