import { RaidHubRoute } from "@/core/RaidHubRoute"
import { cacheControl } from "@/middleware/cache-control"
import { zBigIntString } from "@/schema/input"
import { zNaturalNumber } from "@/schema/output"
import {
    clanLeaderboardSortColumns,
    getClanLeaderboardPosition
} from "@/services/clans/leaderboard"
import { z } from "zod"

export const clanLeaderboardPositionRoute = new RaidHubRoute({
    method: "get",
    description:
        "Get the 1-based position of a clan in the clan leaderboard. Null when the clan is not on it.",
    params: z.object({
        groupId: zBigIntString()
    }),
    query: z.object({
        column: z.enum(clanLeaderboardSortColumns).default("weighted_contest_score")
    }),
    response: {
        errors: [],
        success: {
            statusCode: 200,
            schema: z.object({ position: zNaturalNumber().nullable() }).strict()
        }
    },
    middleware: [cacheControl(60)],
    async handler(req) {
        const position = await getClanLeaderboardPosition(req.params.groupId, req.query.column)

        return RaidHubRoute.ok({ position })
    }
})
