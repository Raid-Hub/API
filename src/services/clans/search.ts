import { pgReader } from "@/integrations/postgres"
import { QueryBudgetMs } from "@/integrations/postgres/budgets"
import { convertStringToBigInt } from "@/integrations/postgres/transformer"
import { ClanSearchResult } from "@/schema/components/Clan"

/** Case insensitive match anywhere in the clan name; names that start with the query come first */
export const searchForClan = async (query: string, count: number) => {
    return await pgReader.queryRows<ClanSearchResult>(
        `SELECT
            clan."group_id"::text AS "groupId",
            clan."name",
            clan."call_sign" AS "callSign",
            clan."clan_banner_data" AS "clanBannerData"
        FROM clan
        LEFT JOIN clan_leaderboard USING (group_id)
        WHERE POSITION($1 IN LOWER(clan."name")) > 0
        ORDER BY
            LOWER(clan."name") = $1 DESC,
            POSITION($1 IN LOWER(clan."name")) = 1 DESC,
            clan_leaderboard."known_member_count" DESC NULLS LAST,
            clan."group_id"
        LIMIT $2`,
        {
            params: [query.toLowerCase(), count],
            timeoutMillis: QueryBudgetMs.playerSearch,
            transformers: {
                groupId: convertStringToBigInt
            }
        }
    )
}
