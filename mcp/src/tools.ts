import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { z } from "zod"
import { RaidHubApiError, RaidHubClient } from "./client"

const MAX_RESULT_CHARS = 20_000

const membershipId = z.string().regex(/^\d+$/, "Destiny membership id, digits only")

const LEADERBOARD_CATEGORIES = [
    "clears",
    "full-clears",
    "sherpas",
    "speedrun",
    "world-first-rankings",
    "in-raid-time"
] as const

const READ_ONLY = {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true
} as const

export class RaidHubTools {
    constructor(private readonly client: RaidHubClient) {}

    register(server: McpServer) {
        server.registerTool(
            "search_player",
            {
                title: "Search players",
                description:
                    "Find Destiny 2 players by Bungie name prefix. Returns membership ids to use with other tools.",
                inputSchema: {
                    query: z.string().min(1).max(40),
                    count: z.number().int().min(1).max(20).default(10)
                },
                annotations: READ_ONLY
            },
            ({ query, count }) =>
                this.call(() => this.client.get("/player/search", { query, count }))
        )

        server.registerTool(
            "get_player_profile",
            {
                title: "Player profile",
                description:
                    "Raid stats, rankings and world-first entries for one player. Private profiles are not available.",
                inputSchema: { membershipId },
                annotations: READ_ONLY
            },
            ({ membershipId }) =>
                this.call(() => this.client.get(`/player/${membershipId}/profile`))
        )

        server.registerTool(
            "get_global_leaderboard",
            {
                title: "Global leaderboard",
                description: "Individual global leaderboard page for a category.",
                inputSchema: {
                    category: z.enum(LEADERBOARD_CATEGORIES),
                    page: z.number().int().min(1).max(100).default(1),
                    count: z.number().int().min(10).max(50).default(25)
                },
                annotations: READ_ONLY
            },
            ({ category, page, count }) =>
                this.call(() =>
                    this.client.get(`/leaderboard/individual/global/${category}`, { page, count })
                )
        )

        server.registerTool(
            "get_instance",
            {
                title: "Raid instance",
                description:
                    "One raid completion or attempt by instance id: activity, time, players and leaderboard ranks.",
                inputSchema: { instanceId: z.string().regex(/^\d+$/, "Digits only") },
                annotations: READ_ONLY
            },
            ({ instanceId }) => this.call(() => this.client.get(`/instance/${instanceId}`))
        )

        server.registerTool(
            "get_clan_stats",
            {
                title: "Clan stats",
                description:
                    "Aggregate raid stats and rankings for a Bungie clan by group id. Heavy: prefer sparingly.",
                inputSchema: { groupId: z.string().regex(/^\d+$/, "Digits only") },
                annotations: READ_ONLY
            },
            ({ groupId }) => this.call(() => this.client.get(`/clan/${groupId}`))
        )

        server.registerTool(
            "get_status",
            {
                title: "RaidHub status",
                description: "Health of RaidHub's data pipeline and the Destiny API.",
                inputSchema: {},
                annotations: READ_ONLY
            },
            () => this.call(() => this.client.get("/status"))
        )
    }

    async call(run: () => Promise<unknown>) {
        try {
            const text = JSON.stringify(await run())
            return {
                content: [
                    {
                        type: "text" as const,
                        text:
                            text.length > MAX_RESULT_CHARS
                                ? `${text.slice(0, MAX_RESULT_CHARS)}... [truncated]`
                                : text
                    }
                ]
            }
        } catch (err) {
            const message =
                err instanceof RaidHubApiError
                    ? `${err.code} (${err.status}): ${err.message}${
                          err.retryAfterSeconds ? `. Retry after ${err.retryAfterSeconds}s` : ""
                      }`
                    : `Request failed: ${err instanceof Error ? err.message : String(err)}`
            return { isError: true, content: [{ type: "text" as const, text: message }] }
        }
    }
}
