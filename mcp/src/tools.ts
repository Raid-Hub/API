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

export class RaidHubTools {
    constructor(private readonly client: RaidHubClient) {}

    register(server: McpServer) {
        server.tool(
            "search_player",
            "Find Destiny 2 players by Bungie name prefix. Returns membership ids to use with other tools.",
            {
                query: z.string().min(1).max(40),
                count: z.number().int().min(1).max(20).default(10)
            },
            ({ query, count }) =>
                this.call(() => this.client.get("/player/search", { query, count }))
        )

        server.tool(
            "get_player_profile",
            "Raid stats, rankings and world-first entries for one player. Private profiles are not available.",
            { membershipId },
            ({ membershipId }) =>
                this.call(() => this.client.get(`/player/${membershipId}/profile`))
        )

        server.tool(
            "get_global_leaderboard",
            "Individual global leaderboard page for a category.",
            {
                category: z.enum(LEADERBOARD_CATEGORIES),
                page: z.number().int().min(1).max(100).default(1),
                count: z.number().int().min(10).max(50).default(25)
            },
            ({ category, page, count }) =>
                this.call(() =>
                    this.client.get(`/leaderboard/individual/global/${category}`, { page, count })
                )
        )

        server.tool(
            "get_instance",
            "One raid completion or attempt by instance id: activity, time, players and leaderboard ranks.",
            { instanceId: z.string().regex(/^\d+$/, "Digits only") },
            ({ instanceId }) => this.call(() => this.client.get(`/instance/${instanceId}`))
        )

        server.tool(
            "get_clan_stats",
            "Aggregate raid stats and rankings for a Bungie clan by group id. Heavy: prefer sparingly.",
            { groupId: z.string().regex(/^\d+$/, "Digits only") },
            ({ groupId }) => this.call(() => this.client.get(`/clan/${groupId}`))
        )

        server.tool(
            "get_status",
            "Health of RaidHub's data pipeline and the Destiny API.",
            {},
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
