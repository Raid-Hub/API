# Unified auth: a standalone auth service on a Cloudflare Worker (draft)

Status: draft for Owen's review, written 2026-12-21. Nothing here is built. It follows `api-access-model.md` (API keys, consumers, tiers) and replaces the stopgap of authenticating the hosted MCP server with a pasted API key.

**Revision (2026-12-21).** The production Postgres database is not migrated by this work. Identity data goes to the auth service's own Turso database. The website's vanity, badges, reports and multis stay in its existing Turso database, and the API does not take them over; where this document says application data moves to the API, that no longer applies. API key owners stay keyed by Bungie membership id. The website's Prisma and Turso setup therefore stay, and phase 6 removes Auth.js but not Prisma.

## Goal

A person signs in with Bungie once, and one service decides what every client of RaidHub may do on their behalf: the website, MCP clients such as Claude Code or claude.ai, the Discord bot, and admin tooling. Clients hold tokens that service issued, scoped to what the person granted. Third-party developers keep API keys for server-to-server use. No two services share a signing secret, and no client can claim to be a user by stating a membership id.

## Domain model

The RaidHub profile is the primary object: the one thing that stands for a person across the whole system. A profile links one or more Bungie accounts, and each Bungie account carries one or more Destiny accounts (a Destiny membership id and type, such as one per platform). Signing in proves control of a Bungie account, and that resolves to a profile; nothing is keyed by a Bungie membership id any more except the link from that account to its profile.

Three words are in use and the code must keep them apart. A **RaidHub profile** is the person-level object described here. A **Bungie account** is a Bungie.net identity that can sign in. A **Destiny account** is one platform membership under a Bungie account, which is what the website's `Profile` model and `destiny_profile` table actually describe today. The website's `Profile` model gets renamed as part of phase 4, because leaving it alone would make "profile" mean two things in the same codebase.

Tokens identify the person by an opaque profile id as the subject, and carry the Bungie and Destiny membership ids of everything linked to that profile, so a grant of `raidhub:player` covers all of a person's linked accounts. The profile id is a new identifier, not a reused Bungie id. Existing people start with one profile and one linked Bungie account each, so the first migration is one-to-one and nothing changes for anyone until they link a second account.

Linking is where the model gets hard. Signing in with a Bungie account that no profile owns creates a profile. Signing in while already signed in, and choosing to add an account, proves control of both and links them. If the second account already belongs to another profile, the two profiles would have to merge, with their keys, grants and stored data, and the plan does not allow that silently: phase 1 must decide whether a merge is supported at all, and until then the link is refused with a clear message.

## How it works today

The website owns Bungie sign-in. Auth.js completes the Bungie OAuth flow in the Web-App, stores the person, a 90-day database session, and their Bungie access and refresh tokens in the Web-App's SQLite database, and uses those tokens for Bungie calls. To call the API as that person it posts their Bungie membership id and Destiny membership ids to `/authorize/user` along with the shared `CLIENT_SECRET`, and the API signs an HS256 JWT valid for 30 days with `JWT_SECRET`. Admins are the users whose `role` column says ADMIN. They get a one-hour token from `/authorize/admin` using `ADMIN_CLIENT_SECRET`.

The weakness is that the API never learns who the person is. It trusts whoever holds `CLIENT_SECRET` to name any user and any Destiny memberships, and a leaked secret mints tokens for anyone. The Discord bot has a similar shape: an API key plus a short JWT signed with `RAIDHUB_JWT_SECRET`. The same SQLite database also holds the site's own data (Destiny profiles, badges, PGCR reports and multis), so identity and application data live together and are keyed by the Bungie membership id.

## Target

A new service, RaidHub Auth, at `auth.raidhub.io`, run as a Cloudflare Worker with its own Turso (libSQL) database. A Worker keeps it cheap, puts it behind the Cloudflare account that already fronts every RaidHub hostname, and means there is no host process to deploy, restart or patch. It is the only thing that talks to Bungie's OAuth, and it owns accounts, roles, linked providers, sessions, grants, refresh tokens and signing keys. No other service holds credentials for its database: everything else reaches it over HTTP. Each environment registers one Bungie redirect URI pointing at it, which also removes the single-redirect limitation that makes local sign-in awkward today.

Every other piece is an OAuth client of the auth service. The website uses the authorization code flow with PKCE and keeps its tokens server-side behind an httpOnly cookie. MCP clients use the OAuth flow the MCP specification describes, with the auth service as the authorization server, its own small consent page, and `mcp.raidhub.io` as the resource server. The Discord bot and admin tooling use client credentials with narrow scopes. API keys stay as they are, the credential for servers that have no user.

The API becomes a resource server. Access tokens are short-lived JWTs signed with an asymmetric key published at a JWKS endpoint, so the API, the MCP server and the website verify them locally with a cached key and never call the auth service on the request path. The auth service is called only to sign in, refresh, revoke, and exchange. The MCP server never forwards a client's token to the API: it exchanges it for a token addressed to the API, or the API accepts it directly because the audience lists it, and that choice is settled in phase 2. Enforcement stays where it is now. Scopes, consumers and rate limits live in the API, and a verified token resolves to a consumer the same way a key does.

If the auth service is down, tokens already issued keep working until they expire, which is why they are short, and API keys are unaffected because they never depended on it. New sign-ins and refreshes fail until it recovers.

First scopes: `raidhub:read` for public data, which is everything the six MCP tools return today, and `raidhub:player` for the signed-in person's own private-player data, mapped to the existing `player:private`. Admin access becomes a scope granted by role, not a separate secret.

## What the auth service owns, and what does not

The auth service owns the RaidHub profile and everything needed to sign into it: the profile and its `role`, the linked Bungie accounts with their Bungie tokens, the Destiny accounts under them, other linked providers, sessions, grants and refresh tokens. The token's list of Destiny membership ids comes from here. `raidhub_access_token` disappears, since the service issues tokens itself.

It should not own the site's other data. Reports, multis and badges are application data about raids and players, not about who someone is, and putting them in an auth service would make it a second application backend. For any of those that are kept, the API gets the table and an endpoint, keyed by the Bungie membership id, and the website calls the API. This is also the part that shrinks the most: in the website source today, `badge` is touched only by an admin tool, `pgcr_report` by the user report procedure and the admin reports view, and `pgcr_multi` by the multi feature. For each feature Owen marks dead, its table and code are dropped instead of migrated. Phase 1 produces the final keep-or-drop list with row counts from production.

The website's production database is already Turso, so the auth service's data starts as a copy of the identity tables into a new Turso database owned by the service, not a change of engine. The two services never share a database: the website keeps its own until phase 4 moves the application data it still needs, and then its Turso database is retired. The website keeps no state of its own at the end, and Prisma leaves it.

One consequence needs a decision before phase 3. The website currently keeps the person's Bungie access token in the session it builds, so it can make Bungie calls as them; which pages depend on that needs an audit in phase 1. When those tokens live in the auth service, the website either asks it to make a Bungie call on the person's behalf or fetches a short-lived Bungie token from it. The first keeps Bungie tokens out of the website entirely and is the better default.

API keys, consumers and tiers stay in the API's `api_access` schema for now, because quotas and scopes are enforced there. Owners are currently referenced by Bungie membership id, so a person with two Bungie accounts gets two consumers and two sets of three keys. Owners stay keyed by Bungie membership id, taken from the token's first Bungie account; no Postgres migration is planned. Moving keys into the auth service later is possible but is not part of this plan.

## Where the website's server code goes

The website's server-side layer is small: twenty-seven tRPC procedures in fifteen files (three of them API-key procedures that the API's developer keys endpoints already replace), all thin wrappers over its Turso database. There is no new backend-for-frontend repository. The eight `user` procedures (connections, primary profile, update user and profile, icon upload URL, delete, remove provider, speedrun.com link) are account management and move to the auth service. The public `profile.getUnique` lookup moves to the API with the application data. The eleven `admin` procedures (badges, vanity, reports), the one `reporting` procedure and the three `multi` procedures move to the API as endpoints, or are deleted if the feature is dead. At the end the website is a frontend that calls the API and the auth service directly, and its tRPC layer, Prisma and Turso setup are removed. The only new repository is the auth service.

## Phases

1. **Foundations and spike.** Create the repository for the Worker (TypeScript), give it its own Turso database, and prove Bungie sign-in works end to end locally with `wrangler dev`. Define the infrastructure in the infra repo's Terraform: the Worker's custom domain at `auth.raidhub.io`, with the signing key and Bungie credentials held as Worker secrets and never in source. Decide whether to adopt a maintained OAuth provider library or write the endpoints, with the storage question under Risks settled first, and decide the token exchange question above. Produce the keep-or-drop list with production row counts. Exit: a short written decision and a working sign-in against a local database.
2. **Authorization server, MCP as the first client.** Authorization server metadata, protected resource metadata for `mcp.raidhub.io`, client registration, authorize and token endpoints, the consent page, revocation, and the API verifying the new tokens through JWKS. The MCP server drops key-header auth in favor of tokens and keeps the key header as a fallback. Exit: Claude Code and claude.ai connect, a person sees and revokes their grant, and per-user rate limits apply. This phase touches no existing login.
3. **Website sign-in moves behind a flag.** Both login paths run side by side and new sessions come from the auth service. Each existing user becomes one profile with one linked Bungie account, and their Destiny accounts come across with it. Exit: the flag is on for everyone for a week with no login regressions, and the old path is idle.
4. **Application data stays put.** Vanity, badges, reports and multis remain in the website's Turso database. Features Owen marks dead are deleted. Exit: the keep-or-drop list is applied.
5. **Bot and admin tooling.** Client credentials replace the Discord JWT secret and the admin secret. Exit: both secrets removed from the API environment.
6. **Delete the old paths.** Remove Auth.js from the website, plus `/authorize/user`, `/authorize/admin`, and `CLIENT_SECRET`, `ADMIN_CLIENT_SECRET` and `JWT_SECRET` as shared secrets.

## Risks

Login is the part of the site that cannot break quietly, so phase 3 is the dangerous one and is built after the MCP client works, behind a flag, with the old path intact until it is idle. A new service is also a new thing to run: it needs monitoring, backups of its Turso database and an on-call answer, and the plan leans on short tokens and cached keys so its outages degrade sign-in without taking the API down.

Running on a Worker adds two things to check in phase 1. The first is storage consistency. Refresh-token rotation and revocation need a strongly consistent store, and Cloudflare's OAuth provider library for Workers, as I understand it, keeps its grants and tokens in Workers KV, which is only eventually consistent. If that is right, the library cannot hold token state and Turso has to, which means either a custom storage layer under the library or writing the endpoints ourselves; I have not verified either the library's storage options or how well Turso's HTTP client behaves from a Worker, so both are spike items. The second is limits: a Worker has CPU-time and subrequest caps, so each sign-in, which involves calls to Bungie and to Turso, must stay well inside them. Auth code is easy to get subtly wrong, so the plan favors a maintained library and the spec's own security guidance over inventing flows, and anything touching tokens or consent gets a security review before it ships. Repo rules also mark auth, migrations and workflows as human-only, so each phase is drafted as PRs for review and applied by hand, as the key-name migration was.

Bungie tokens are the sharpest edge. OAuth refresh tokens are normally bound to the client that obtained them, so if the auth service uses a different Bungie OAuth app than the website does today, the stored refresh tokens will not work for it and everyone signs in again once; their accounts and data are still matched by Bungie membership id. Keeping the same Bungie app and changing its redirect URI at cutover avoids that but makes the cutover a single switch that also breaks the old path. Phase 1 settles which.

## Open questions for Owen

- Does the profile live in the auth service, as this plan assumes? In the API today, only four routes check a person's Destiny accounts (`/player/:id/profile`, `/history`, `/teammates` and `/instances`, through `canAccessProtectedResource`), and each one compares the target membership id against the list inside the token, with no lookup at all. Key management, the audit log and the admin check use the token's subject and role the same way. So the API needs no network call to the auth service for any route it has now, and the profile-to-accounts mapping is read only when a token is minted. The one public, hot lookup is on the website: vanity URLs and the primary account, which the website resolves from its own database today. That moves to the API in phase 4 as a lookup keyed by vanity, so it belongs with the application data and does not force the profile into the core backend. The costs that remain are stale claims, because an unlinked account stays in a token until it expires, which short-lived tokens bound (today's user tokens last 30 days), and the claim list growing with the number of linked accounts.
- Is merging two profiles ever allowed, or is a Bungie account permanently in one profile? Refusing is simpler and safer; supporting it needs rules for keys, roles and data.
- Which website features are dead and can be dropped instead of migrated: badges, PGCR reports, multis, linked providers (Discord, Twitch, Twitter, YouTube, speedrun.com)? Every one dropped shrinks phase 4.
- Should the auth service start as a copy of the website's Turso data in a new database, as the plan assumes, or reuse the existing database for a while? Reuse is faster but leaves two services sharing tables until phase 4.
- Should the hosted MCP server also move to a Worker? It would put both new services on the same platform and drop the host role in infra#36, at the cost of rewriting its HTTP layer for the Workers runtime.
- Is `raidhub:read` plus `raidhub:player` the right first pair of scopes, and should any grant ever allow writes such as reporting?
- Is one forced Bungie sign-in at cutover acceptable, given the refresh-token point above?
- Is the production Bungie app's redirect URI the website's callback today, and who can change it?
- Should the website call Bungie through the auth service, or fetch short-lived Bungie tokens from it?

## Not in scope

Single sign-on with providers other than Bungie as the primary identity (Discord, Twitch and the rest stay linked accounts), changes to API key issuance, and any change to the rate-limit model. The hosted MCP endpoint in API#197 ships with key-header auth first and gains token auth in phase 2.
