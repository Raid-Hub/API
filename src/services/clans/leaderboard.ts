import { pgReader } from "@/integrations/postgres"
import { QueryBudgetMs } from "@/integrations/postgres/budgets"
import { convertStringToBigInt, convertStringToDate } from "@/integrations/postgres/transformer"
import { ClanLeaderboardEntry } from "@/schema/components/Clan"

export const clanLeaderboardSortColumns = [
    "clears",
    "average_clears",
    "fresh_clears",
    "average_fresh_clears",
    "sherpas",
    "average_sherpas",
    "time_played_seconds",
    "average_time_played_seconds",
    "total_contest_score",
    "weighted_contest_score"
] as const

const validateColumn = (column: (typeof clanLeaderboardSortColumns)[number]) => {
    if (!clanLeaderboardSortColumns.includes(column)) {
        // Just an extra layer of run-time validation to ensure that the column is one of the valid columns
        throw new TypeError(`Invalid column: ${column}`)
    }
}

/** Ties break on group_id so that pages and positions agree */
const orderBy = (column: (typeof clanLeaderboardSortColumns)[number]) => {
    validateColumn(column)
    return `${column} DESC, group_id`
}

export const getClanLeaderboard = async ({
    skip,
    take,
    column
}: {
    skip: number
    take: number
    column: (typeof clanLeaderboardSortColumns)[number]
}) => {
    return await pgReader.queryRows<ClanLeaderboardEntry>(
        `SELECT
            JSONB_BUILD_OBJECT(
                'groupId', clan."group_id"::text,
                'name', clan.name,
                'callSign', clan.call_sign,
                'motto', clan."motto",
                'clanBannerData', clan."clan_banner_data",
                'lastUpdated', TO_CHAR(clan."updated_at" AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
                'knownMemberCount', clan_leaderboard."known_member_count"::int
            ) AS "clan",
            "clears"::int,
            "average_clears"::int AS "averageClears",
            "fresh_clears"::int AS "freshClears",
            "average_fresh_clears"::int AS "averageFreshClears",
            "sherpas"::int,
            "average_sherpas"::int AS "averageSherpas",
            "time_played_seconds"::int AS "timePlayedSeconds",
            "average_time_played_seconds"::int AS "averageTimePlayedSeconds",
            "total_contest_score" AS "totalContestScore",
            "weighted_contest_score" AS "weightedContestScore"
        FROM clan_leaderboard
        INNER JOIN clan USING (group_id)
        ORDER BY ${orderBy(column)}
        OFFSET $1
        LIMIT $2`,
        {
            params: [skip, take],
            timeoutMillis: QueryBudgetMs.leaderboard,
            transformers: {
                clan: {
                    groupId: convertStringToBigInt,
                    lastUpdated: convertStringToDate
                }
            }
        }
    )
}

/** The page holding the clan, or null when it is not on the leaderboard */
export const searchClanLeaderboard = async ({
    groupId,
    take,
    column
}: {
    groupId: bigint | string
    take: number
    column: (typeof clanLeaderboardSortColumns)[number]
}) => {
    const result = await pgReader.queryRow<{ position: number }>(
        `SELECT "position"
        FROM (
            SELECT group_id, (ROW_NUMBER() OVER (ORDER BY ${orderBy(column)}))::int AS "position"
            FROM clan_leaderboard
            INNER JOIN clan USING (group_id)
        ) AS ranked
        WHERE group_id = $1::bigint`,
        { params: [groupId], timeoutMillis: QueryBudgetMs.leaderboard }
    )
    if (!result) return null

    const page = Math.ceil(result.position / take)
    return {
        page,
        entries: await getClanLeaderboard({ skip: (page - 1) * take, take, column })
    }
}
