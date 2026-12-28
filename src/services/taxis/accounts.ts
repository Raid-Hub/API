import { pgAdmin, pgReader } from "@/integrations/postgres"
import { PlayerInfo } from "@/schema/components/PlayerInfo"
import { TaxiAccount } from "@/schema/components/TaxiAccount"
import { getPlayer } from "@/services/player"

// Must match shuttleCutoffSeconds in Services lib/services/bots, which does the recount.
const TAXI_CUTOFF_SECONDS = 60

type TaxiRecord = Pick<TaxiAccount, "status" | "decidedAt" | "recountedAt">
type TaxiActivity = Pick<
    TaxiAccount,
    "runs" | "completions" | "medianSecondsPlayed" | "affectedRuns"
>

const getRecord = async (membershipId: bigint | string) => {
    return await pgReader.queryRow<TaxiRecord>(
        `SELECT status, decided_at AS "decidedAt", recounted_at AS "recountedAt"
        FROM core.bot_account
        WHERE membership_id = $1::bigint`,
        { params: [membershipId] }
    )
}

// A run is affected when the account left it early and someone else in it still counts.
const getActivity = async (membershipId: bigint | string) => {
    return await pgReader.queryRow<TaxiActivity>(
        `SELECT
            COUNT(*)::int AS "runs",
            COUNT(*) FILTER (WHERE me.completed)::int AS "completions",
            percentile_cont(0.5) WITHIN GROUP (ORDER BY me.time_played_seconds) AS "medianSecondsPlayed",
            COUNT(*) FILTER (
                WHERE NOT me.completed
                    AND me.time_played_seconds < $2
                    AND EXISTS (
                        SELECT 1 FROM core.instance_player other
                        WHERE other.instance_id = me.instance_id
                            AND other.membership_id <> me.membership_id
                            AND (
                                other.completed
                                OR other.time_played_seconds >= $2
                                OR NOT EXISTS (
                                    SELECT 1 FROM core.bot_account b
                                    WHERE b.membership_id = other.membership_id AND b.status = 'approved'
                                )
                            )
                    )
            )::int AS "affectedRuns"
        FROM core.instance_player me
        WHERE me.membership_id = $1::bigint`,
        { params: [membershipId, TAXI_CUTOFF_SECONDS] }
    )
}

const describeAccount = async (playerInfo: PlayerInfo): Promise<TaxiAccount> => {
    const [record, activity] = await Promise.all([
        getRecord(playerInfo.membershipId),
        getActivity(playerInfo.membershipId)
    ])

    return {
        playerInfo,
        status: record?.status ?? null,
        decidedAt: record?.decidedAt ?? null,
        recountedAt: record?.recountedAt ?? null,
        ...activity!
    }
}

export const getTaxiAccount = async (membershipId: bigint | string) => {
    const player = await getPlayer(membershipId)
    return player ? await describeAccount(player) : null
}

export const listTaxiAccounts = async () => {
    const rows = await pgReader.queryRows<{ membershipId: string }>(
        `SELECT membership_id::text AS "membershipId"
        FROM core.bot_account
        ORDER BY decided_at DESC NULLS FIRST, created_at DESC`
    )
    const accounts = await Promise.all(rows.map(row => getTaxiAccount(row.membershipId)))
    return accounts.filter((account): account is TaxiAccount => account !== null)
}

// Rows are never deleted: the recount restores past runs only for a decided row.
export const decideTaxiAccount = async (data: {
    membershipId: bigint | string
    status: "approved" | "rejected"
    decidedBy: string | null
    evidence: TaxiActivity
}) => {
    const stmnt = await pgAdmin.prepare(`
        INSERT INTO core.bot_account (membership_id, status, decided_by, decided_at, evidence)
        VALUES ($1::bigint, $2, $3, NOW(), $4::jsonb)
        ON CONFLICT (membership_id) DO UPDATE SET
            status = EXCLUDED.status,
            decided_by = EXCLUDED.decided_by,
            decided_at = EXCLUDED.decided_at,
            evidence = EXCLUDED.evidence`)

    await stmnt.execute({
        params: [data.membershipId, data.status, data.decidedBy, JSON.stringify(data.evidence)]
    })
}
