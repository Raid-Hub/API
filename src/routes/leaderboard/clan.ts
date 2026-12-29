import { RaidHubRoute } from "@/core/RaidHubRoute"
import { cacheControl } from "@/middleware/cache-control"
import { zClanLeaderboardEntry } from "@/schema/components/Clan"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { zInt64, zNaturalNumber } from "@/schema/output"
import { zLeaderboardPagination } from "@/schema/query/LeaderboardPagination"
import {
    clanLeaderboardSortColumns,
    getClanLeaderboard,
    searchClanLeaderboard
} from "@/services/clans/leaderboard"
import { z } from "zod"

export const clanLeaderboardRoute = new RaidHubRoute({
    method: "get",
    description:
        "Get a page of the clan leaderboard. Pass a group id as `search` to get the page holding that clan.",
    query: zLeaderboardPagination.extend({
        column: z.enum(clanLeaderboardSortColumns).default("weighted_contest_score")
    }),
    response: {
        errors: [
            {
                statusCode: 404,
                code: ErrorCode.ClanNotOnLeaderboardError,
                schema: z.object({
                    groupId: zInt64()
                })
            }
        ],
        success: {
            statusCode: 200,
            schema: z
                .object({
                    page: zNaturalNumber(),
                    count: zNaturalNumber(),
                    entries: z.array(zClanLeaderboardEntry)
                })
                .strict()
        }
    },
    middleware: [cacheControl(60)],
    async handler(req) {
        const { page, count, column, search } = req.query

        if (search) {
            const data = await searchClanLeaderboard({ groupId: search, take: count, column })

            if (!data) {
                return RaidHubRoute.fail(ErrorCode.ClanNotOnLeaderboardError, { groupId: search })
            }

            return RaidHubRoute.ok({ page: data.page, count, entries: data.entries })
        }

        const entries = await getClanLeaderboard({ skip: (page - 1) * count, take: count, column })

        return RaidHubRoute.ok({ page, count, entries })
    }
})
