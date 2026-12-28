import { pgReader } from "@/integrations/postgres"
import { convertUInt32Value } from "@/integrations/postgres/transformer"
import { activityHistoryQueryTimer } from "@/integrations/prometheus/metrics"
import { withHistogramTimer } from "@/integrations/prometheus/util"
import { InstanceForPlayer } from "@/schema/components/InstanceForPlayer"
import { attachDifficultyTiers } from "@/services/difficulty-tier/resolve"
import { SQL_INSTANCE_COLUMNS, SQL_INSTANCE_JOINS } from "@/services/instance/instance-sql"

export const getActivities = async (
    membershipId: bigint | string,
    {
        count,
        cursor,
        cutoff
    }: {
        count: number
        cutoff?: Date
        cursor?: Date
    }
) => {
    return await withHistogramTimer(
        activityHistoryQueryTimer,
        {
            count: count,
            cursor: String(!!cursor),
            cutoff: String(!!cutoff)
        },
        async () => {
            // Build parameters conditionally to avoid unused parameters
            const params: unknown[] = [membershipId, count]
            let paramIndex = 2

            if (cursor) {
                params.push(cursor)
            }
            if (cutoff) {
                params.push(cutoff)
            }

            const rows = await pgReader.queryRows<Omit<InstanceForPlayer, "difficultyTier">>(
                `SELECT
                    ${SQL_INSTANCE_COLUMNS},
                    JSONB_BUILD_OBJECT(
                        'completed', instance_player.completed,
                        'sherpas', instance_player.sherpas::int,
                        'isFirstClear', instance_player.is_first_clear,
                        'timePlayedSeconds', instance_player.time_played_seconds::int
                    ) as player
                FROM instance_player
                ${SQL_INSTANCE_JOINS}
                WHERE membership_id = $1::bigint
                ${cursor ? `AND instance.date_completed < $${++paramIndex}` : ""}
                ${cutoff ? `AND instance.date_completed > $${++paramIndex}` : ""}
                ORDER BY instance.date_completed DESC
                LIMIT $2;`,
                // Note: the use of strictly less than is important because the cursor is the date of the last activity
                // that was fetched. If we used less than or equal to, we would fetch the same activity twice.
                {
                    params,
                    transformers: {
                        hash: convertUInt32Value,
                        skullHashes: convertUInt32Value
                    }
                }
            )

            return attachDifficultyTiers(rows)
        }
    )
}
