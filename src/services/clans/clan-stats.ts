import { pgReader } from "@/integrations/postgres"
import { convertStringToBigInt, convertStringToDate } from "@/integrations/postgres/transformer"
import { ClanStats } from "@/schema/components/Clan"
import { sqlIsApprovedTaxi } from "@/services/taxis/exclusion"

export const getClanStats = async (
    groupId: string | bigint,
    membershipIds: bigint[] | string[]
) => {
    const clanStats = await pgReader.queryRow<ClanStats>(
        `WITH "membership_ids" AS (
            SELECT unnest($1::bigint[]) AS membership_id
        ),
        "ranked_scores" AS (
            SELECT 
                "membership_id",
                COALESCE(player."wfr_score", 0) AS "score",
                ROW_NUMBER() OVER (ORDER BY player."wfr_score" DESC) AS "intra_clan_ranking"
            FROM membership_ids
            LEFT JOIN player USING (membership_id)
        ),
        "member_stats" AS (
            SELECT 
                JSONB_BUILD_OBJECT(
                    'playerInfo', CASE WHEN player IS NULL THEN NULL ELSE JSONB_BUILD_OBJECT(
                        'membershipId', player."membership_id"::text,
                        'membershipType', player."membership_type",
                        'iconPath', player."icon_path",
                        'displayName', player."display_name",
                        'bungieGlobalDisplayName', player."bungie_global_display_name",
                        'bungieGlobalDisplayNameCode', player."bungie_global_display_name_code",
                        'lastSeen', player."last_seen",
                        'isPrivate', player."is_private",
                        'cheatLevel', player."cheat_level",
                        'isTaxi', ${sqlIsApprovedTaxi(`player."membership_id"`)}
                    ) END,
                    'stats', JSONB_BUILD_OBJECT(
                        'clears', COALESCE(player."clears", 0)::int,
                        'freshClears',  COALESCE(player."fresh_clears", 0)::int,
                        'sherpas',  COALESCE(player."sherpas", 0)::int,
                        'totalTimePlayedSeconds', COALESCE(player."total_time_played_seconds", 0)::int,
                        'contestScore', COALESCE(rs."score", 0)::DOUBLE PRECISION
                    )
                ) as "_member"
            FROM membership_ids
            LEFT JOIN player USING (membership_id)
            LEFT JOIN ranked_scores rs USING (membership_id)
        ),
        "live_aggregates" AS (
            SELECT 
                SUM(("_member"->'stats'->>'clears')::int) AS clears,
                AVG(("_member"->'stats'->>'clears')::int) AS average_clears,
                SUM(("_member"->'stats'->>'freshClears')::int) AS fresh_clears,
                AVG(("_member"->'stats'->>'freshClears')::int) AS average_fresh_clears,
                SUM(("_member"->'stats'->>'sherpas')::int) AS sherpas,
                AVG(("_member"->'stats'->>'sherpas')::int) AS average_sherpas,
                SUM(("_member"->'stats'->>'totalTimePlayedSeconds')::int) AS time_played_seconds,
                AVG(("_member"->'stats'->>'totalTimePlayedSeconds')::int) AS average_time_played_seconds,
                SUM(("_member"->'stats'->>'contestScore')::DOUBLE PRECISION) AS total_contest_score
            FROM "member_stats"
        ),
        "clan_ranks" AS (
            SELECT
                c.group_id,
                c.weighted_contest_score,
                CASE WHEN c.clears IS NULL THEN 1 ELSE 1 + COUNT(*) FILTER (WHERE o.clears IS NULL OR o.clears > c.clears) END AS "clears_rank",
                CASE WHEN c.fresh_clears IS NULL THEN 1 ELSE 1 + COUNT(*) FILTER (WHERE o.fresh_clears IS NULL OR o.fresh_clears > c.fresh_clears) END AS "fresh_clears_rank",
                CASE WHEN c.sherpas IS NULL THEN 1 ELSE 1 + COUNT(*) FILTER (WHERE o.sherpas IS NULL OR o.sherpas > c.sherpas) END AS "sherpas_rank",
                CASE WHEN c.time_played_seconds IS NULL THEN 1 ELSE 1 + COUNT(*) FILTER (WHERE o.time_played_seconds IS NULL OR o.time_played_seconds > c.time_played_seconds) END AS "time_played_seconds_rank",
                CASE WHEN c.total_contest_score IS NULL THEN 1 ELSE 1 + COUNT(*) FILTER (WHERE o.total_contest_score IS NULL OR o.total_contest_score > c.total_contest_score) END AS "total_contest_score_rank",
                CASE WHEN c.weighted_contest_score IS NULL THEN 1 ELSE 1 + COUNT(*) FILTER (WHERE o.weighted_contest_score IS NULL OR o.weighted_contest_score > c.weighted_contest_score) END AS "weighted_contest_score_rank"
            FROM clan_leaderboard c
            CROSS JOIN clan_leaderboard o
            WHERE c.group_id = $2::bigint
            GROUP BY c.group_id, c.clears, c.fresh_clears, c.sherpas, c.time_played_seconds, c.total_contest_score, c.weighted_contest_score
        )
        SELECT
            _member_stats."members",
            JSONB_BUILD_OBJECT(
                'ranks', CASE WHEN clan_ranks IS NOT NULL THEN JSONB_BUILD_OBJECT(
                    'clearsRank', clan_ranks."clears_rank"::int,
                    'freshClearsRank', clan_ranks."fresh_clears_rank"::int,
                    'sherpasRank', clan_ranks."sherpas_rank"::int,
                    'timePlayedSecondsRank', clan_ranks."time_played_seconds_rank"::int,
                    'totalContestScoreRank', clan_ranks."total_contest_score_rank"::int,
                    'weightedContestScoreRank', clan_ranks."weighted_contest_score_rank"::int
                ) ELSE NULL END,
                'stats', JSONB_BUILD_OBJECT(
                    'clears', COALESCE("live_aggregates"."clears", 0)::int,
                    'averageClears', ROUND(COALESCE("live_aggregates"."average_clears", 0))::int,
                    'freshClears', COALESCE("live_aggregates"."fresh_clears", 0)::int,
                    'averageFreshClears', ROUND(COALESCE("live_aggregates"."average_fresh_clears", 0))::int,
                    'sherpas', COALESCE("live_aggregates"."sherpas", 0)::int,
                    'averageSherpas', ROUND(COALESCE("live_aggregates"."average_sherpas", 0))::int,
                    'timePlayedSeconds', COALESCE("live_aggregates"."time_played_seconds", 0)::int,
                    'averageTimePlayedSeconds', ROUND(COALESCE("live_aggregates"."average_time_played_seconds", 0))::int,
                    'totalContestScore', COALESCE("live_aggregates"."total_contest_score", 0),
                    'weightedContestScore', ROUND(COALESCE(clan_ranks."weighted_contest_score", 0))
                )
            ) AS "aggregateStats"
        FROM (SELECT JSONB_AGG(member_stats."_member") AS "members" FROM "member_stats") AS "_member_stats"
        CROSS JOIN "live_aggregates"
        LEFT JOIN clan_ranks ON clan_ranks."group_id" = $2::bigint`,
        {
            params: [membershipIds, groupId],
            transformers: {
                members: {
                    playerInfo: {
                        membershipId: convertStringToBigInt,
                        lastSeen: convertStringToDate
                    }
                }
            }
        }
    )

    if (!clanStats) {
        throw new TypeError("Unexpected null result from clan stats query")
    }

    return clanStats
}
