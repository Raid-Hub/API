# raidhub-mcp

Read-only [MCP](https://modelcontextprotocol.io) server for the [RaidHub](https://raidhub.io) API: Destiny 2 raid stats, leaderboards, clans and instances. Every call uses your own API key, so it is attributed to you and counts against your rate limit.

Create a key at https://raidhub.io/account/api-keys.

## Use the hosted server

    https://mcp.raidhub.io/mcp

Send your key as `X-API-Key` or `Authorization: Bearer <key>`.

When the server is run with `AUTH_JWKS_URL` and `AUTH_ISSUER` set, it also accepts RaidHub access tokens (`Authorization: Bearer <token>`, audience `https://mcp.raidhub.io`) and publishes OAuth protected resource metadata at `/.well-known/oauth-protected-resource` (RFC 9728), which unauthenticated requests are pointed to by a `WWW-Authenticate` challenge. A token authenticates the caller but is not yet forwarded to the API, so tool calls made with one reach the API without a credential.

Claude Code:

    claude mcp add --transport http raidhub https://mcp.raidhub.io/mcp --header "X-API-Key: <your key>"

## Run it locally

Needs Node 18 or newer.

    claude mcp add raidhub -e RAIDHUB_API_KEY=<your key> -- npx -y raidhub-mcp

Any client that launches stdio servers works the same way:

```json
{
  "mcpServers": {
    "raidhub": {
      "command": "npx",
      "args": ["-y", "raidhub-mcp"],
      "env": { "RAIDHUB_API_KEY": "<your key>" }
    }
  }
}
```

Set `RAIDHUB_API_URL` to point at a different API, such as a local one.

## Tools

All tools are read-only. Admin, auth and private-player endpoints are not exposed.

| Tool | Returns |
| --- | --- |
| `search_player` | Players matching a Bungie name prefix, with membership ids |
| `get_player_profile` | Raid stats, rankings and world-first entries for one player |
| `get_global_leaderboard` | One page of a global leaderboard category |
| `get_instance` | One raid completion or attempt by instance id |
| `get_clan_stats` | Aggregate stats and rankings for a clan (heavy, rate limited more tightly) |
| `get_status` | Health of RaidHub's data pipeline and the Destiny API |

## Development

    bun install
    RAIDHUB_API_KEY=... bun run start         # stdio
    PORT=8788 bun run start:http              # hosted mode: POST /mcp, GET /healthz
    bun run build                             # dist/index.js (stdio) and dist/serve.js (hosted)

The hosted server holds no key of its own. It forwards the caller's key to the API, and it only answers requests whose `Host` is in `MCP_ALLOWED_HOSTS`.

## Releasing

1. Bump `version` in `package.json` and `server.json` (both, including `packages[0].version`).
2. `npm publish --access public` from this directory. `prepublishOnly` builds first.
3. `mcp-publisher login dns --domain raidhub.io` (needs the `raidhub.io` TXT record), then `mcp-publisher publish`.
