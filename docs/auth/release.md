# Unified auth: deploy order and release plan

Tracking: Raid-Hub/API#198. No change touches the production Postgres schema. Identity data lives in the auth service's own Turso database; the website keeps its existing Turso database for vanity, badges, reports and multis; API keys stay keyed by Bungie membership id. Auth, token signing and workflows are human-only, so Owen applies each step below by hand.

## PRs, in merge order

| Step | Repo | PRs |
|---|---|---|
| 1 | Auth | #1 foundations, #2 OAuth server (stacked), #3 client credentials (stacked) |
| 2 | API | #205 verify auth-service tokens |
| 3 | API | #213 client-credential tokens for bot and admin, stacked on #205 |
| 4 | API | #209 MCP token auth, stacked on #197 |
| 5 | Web-App | #486 sign-in behind `NEW_AUTH_ENABLED`, then #487 |
| 6 | Discord bot | raidhub-discord#10, off by default |
| 7 | API, Web-App | #208 removes `/authorize/*` and shared secrets, then Web-App #488 removes Auth.js; both merge last |

## Deploy order

1. **Auth worker.** Merge Auth#1 to #3, create the Turso database, apply `Schema.statements` by hand, set the Worker secrets (`TURSO_URL`, `TURSO_AUTH_TOKEN`, `SIGNING_KEY_JWK`, `SIGNING_KEY_ID`, `STATE_SECRET`, `SESSION_SECRET`, `BUNGIE_CLIENT_ID`, `BUNGIE_CLIENT_SECRET`, `BUNGIE_API_KEY`) and `wrangler deploy`. The generated ones are in the personal 1Password RaidHub vault as "RaidHub Auth Worker secrets". Check `/healthz` and `/.well-known/jwks.json`. Before phase 2 goes live, rate limit `/register` at Cloudflare and get a security review of the token code; refresh rotation uses libSQL transactions that have only run in memory, so test it on the real database first.
2. **infra.** Terraform for the `auth.raidhub.io` domain, after step 1 so the route has something behind it.
3. **API #205**, then **#213**. Both accept the new tokens alongside the old HS256 ones, off until `AUTH_JWKS_URL` and `AUTH_ISSUER` are set. Check that a token from step 1 authorizes a private-player route and that old tokens still work.
4. **MCP #209** after infra#36 and #37 are applied. The server verifies tokens but forwards no credential to the API yet, so tool calls fail for token users until that is settled.
5. **Web-App #486**, with the website client registered in the auth service (redirect `<origin>/api/auth/new/callback`) and `AUTH_ISSUER`, `AUTH_CLIENT_ID`, `AUTH_REDIRECT_URI` set. Flag off, then on for Owen, then everyone, then a week with the old path idle.
6. **Bot**: provision a client with `--scope "raidhub:read raidhub:bot"`, deploy API #213 first, then set `RAIDHUB_AUTH_MODE=client_credentials`. The bot sends the Discord context in `X-RaidHub-Discord-Context`.
7. **Removals last**: API #208 and Web-App #488, after a week of API logs with no calls to `/authorize/*`. This is the only irreversible step.

## Known gaps

- Web-App #488 removes Auth.js, not Prisma. The website's Turso database stays for vanity, badges, reports and multis; those features are dropped later if dead.
- With the flag on, the website session has no Bungie token, so features calling Bungie as the user stop working until that open question is settled. Linking Discord, Twitch, Twitter and YouTube accounts is removed in #488.
- Admin calls made with a client token have no Bungie id, so the audit log skips them.
- API workflows still set the removed secrets, and `docs/architecture/api.md` section 3 describes the old routes; both are human-only edits.
- Expired auth codes and refresh tokens are not purged. A leaked confidential client secret is revoked by deleting its `client_credential` row.
- The `Session`, `VerificationToken` and `RaidHubAccessToken` tables in the website's Turso database become unused; dropping them is a hand-applied migration.

## CI state

Auth#1 to #3, API#205, #213, #208 and #209, and Web-App#486 to #488 pass their checks (re-confirm on #213 and #208 after the rework). The bot PR fails Lint on files it does not change, and its `test_known_codes` also fails on main.

## History

Services#110 and #111 (Postgres migrations), and API#206 and #210 to #212 (profile-id key owners and application data in Postgres), were closed: we are not migrating Postgres. An accidental merge had put the phase 5 commit on the #206 branch, which marked #207 merged into that branch (not main); #213 replaces it.
