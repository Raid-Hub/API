import { pgReader } from "@/integrations/postgres"
import { convertUInt32Value } from "@/integrations/postgres/transformer"
import { SharedInstance } from "@/schema/components/SharedInstance"
import { attachDifficultyTiers } from "@/services/difficulty-tier/resolve"
import { SQL_INSTANCE_COLUMNS, SQL_INSTANCE_JOINS } from "@/services/instance/instance-sql"

/**
 * Every instance that holds one of the player's accounts and one of the other player's accounts,
 * newest first. The player block describes the first of the two.
 */
export const getSharedInstances = async (
    membershipIds: readonly (bigint | string)[],
    otherMembershipIds: readonly (bigint | string)[],
    { count }: { count: number }
) => {
    // Each account pairing probes the instance_player primary key, so the cost follows the
    // player's own history, not the other player's.
    const rows = await pgReader.queryRows<Omit<SharedInstance, "difficultyTier">>(
        `WITH shared AS (
            SELECT
                mine.instance_id,
                bool_or(mine.completed) AS completed,
                bool_or(mine.completed AND theirs.completed) AS cleared_together,
                bool_or(mine.is_first_clear) AS is_first_clear,
                max(mine.sherpas) AS sherpas,
                max(mine.time_played_seconds) AS time_played_seconds
            FROM instance_player mine
            INNER JOIN instance_player theirs
                ON theirs.instance_id = mine.instance_id
                AND theirs.membership_id = ANY($2::bigint[])
                AND theirs.membership_id <> mine.membership_id
            WHERE mine.membership_id = ANY($1::bigint[])
            GROUP BY mine.instance_id
        )
        SELECT
            ${SQL_INSTANCE_COLUMNS},
            shared.cleared_together AS "clearedTogether",
            JSONB_BUILD_OBJECT(
                'completed', shared.completed,
                'sherpas', shared.sherpas::int,
                'isFirstClear', shared.is_first_clear,
                'timePlayedSeconds', shared.time_played_seconds::int
            ) AS player
        FROM shared
        ${SQL_INSTANCE_JOINS}
        WHERE instance.player_count <= 25
        ORDER BY instance.date_completed DESC
        LIMIT $3`,
        {
            params: [membershipIds.map(String), otherMembershipIds.map(String), count],
            transformers: {
                hash: convertUInt32Value,
                skullHashes: convertUInt32Value
            }
        }
    )

    return attachDifficultyTiers(rows)
}
