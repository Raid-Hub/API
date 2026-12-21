# raidhub-mcp

Read-only MCP server for the RaidHub API. Runs locally and calls the public HTTP API with your own key, so every call is attributed and rate-limited like any other client.

    cd mcp && bun install
    RAIDHUB_API_KEY=... bun run start

Claude Code: `claude mcp add raidhub -e RAIDHUB_API_KEY=... -- bun run /path/to/API/mcp/src/index.ts`

Set `RAIDHUB_API_URL` to point at staging or a local API.

Tools: `search_player`, `get_player_profile`, `get_global_leaderboard`, `get_instance`, `get_clan_stats`, `get_status`. Admin, auth and private-player endpoints are deliberately not exposed. See `docs/plans/api-mcp-server.md` in the workspace for the plan and the tools still to add.
