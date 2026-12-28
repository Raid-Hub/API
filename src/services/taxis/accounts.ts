import { getClickhouseClient } from "@/integrations/clickhouse/client"
import { pgAdmin, pgReader } from "@/integrations/postgres"
import { PlayerInfo } from "@/schema/components/PlayerInfo"
import { TaxiAccount } from "@/schema/components/TaxiAccount"
import { getPlayer } from "@/services/player"
import { TAXI_CUTOFF_SECONDS } from "@/services/taxis/exclusion"

const ACTIVITY_WINDOW_DAYS = 30

type TaxiRecord = Pick<TaxiAccount, "status" | "decidedAt" | "recountedAt">
type TaxiActivity = Pick<
    TaxiAccount,
    "runs" | "completions" | "medianSecondsPlayed" | "affectedRuns"
>

const noActivity: TaxiActivity = {
    runs: 0,
    completions: 0,
    medianSecondsPlayed: null,
    affectedRuns: 0
}

const getRecords = async (membershipIds: string[]) => {
    const rows = await pgReader.queryRows<TaxiRecord & { membershipId: string }>(
        `SELECT membership_id::text AS "membershipId", status,
            decided_at AS "decidedAt", recounted_at AS "recountedAt"
        FROM core.bot_account
        WHERE membership_id = ANY($1::bigint[])`,
        { params: [membershipIds] }
    )
    return new Map(rows.map(({ membershipId, ...record }) => [membershipId, record]))
}

const getApprovedIds = async () => {
    const rows = await pgReader.queryRows<{ membershipId: string }>(
        `SELECT membership_id::text AS "membershipId"
        FROM core.bot_account
        WHERE status = 'approved'`
    )
    return rows.map(row => row.membershipId)
}

// A run is affected when the account left it early and someone else in it still counts.
// LIMIT 1 BY drops the second copy of a run ClickHouse has not merged yet.
const getActivity = async (membershipIds: string[]) => {
    const response = await getClickhouseClient().query({
        format: "JSON",
        query: `
            SELECT
                toString(pid) AS membershipId,
                toUInt32(count()) AS runs,
                toUInt32(countIf(done = 1)) AS completions,
                quantileExactInclusive(0.5)(seconds_played) AS medianSecondsPlayed,
                toUInt32(countIf(
                    done = 0 AND seconds_played < {cutoff:UInt32} AND arrayExists(
                        (id, completed, seconds) -> id != pid AND (
                            completed = 1
                            OR seconds >= {cutoff:UInt32}
                            OR NOT has(arrayMap(x -> toInt64(x), {approved:Array(String)}), id)
                        ),
                        member_ids, member_completed, member_seconds
                    )
                )) AS affectedRuns
            FROM (
                SELECT
                    players.membership_id AS member_ids,
                    players.completed AS member_completed,
                    players.time_played_seconds AS member_seconds
                FROM instance
                WHERE date_completed >= now() - toIntervalDay({days:UInt32})
                    AND hasAny(players.membership_id, arrayMap(x -> toInt64(x), {ids:Array(String)}))
                LIMIT 1 BY instance_id
            )
            ARRAY JOIN member_ids AS pid, member_completed AS done, member_seconds AS seconds_played
            WHERE has(arrayMap(x -> toInt64(x), {ids:Array(String)}), pid)
            GROUP BY pid`,
        query_params: {
            ids: membershipIds,
            approved: await getApprovedIds(),
            cutoff: TAXI_CUTOFF_SECONDS,
            days: ACTIVITY_WINDOW_DAYS
        }
    })
    const { data } = await response.json<TaxiActivity & { membershipId: string }>()
    return new Map(data.map(({ membershipId, ...activity }) => [membershipId, activity]))
}

const describeAccounts = async (players: PlayerInfo[]): Promise<TaxiAccount[]> => {
    if (!players.length) return []

    const membershipIds = players.map(player => String(player.membershipId))
    const [records, activity] = await Promise.all([
        getRecords(membershipIds),
        getActivity(membershipIds)
    ])

    return players.map(playerInfo => {
        const membershipId = String(playerInfo.membershipId)
        const record = records.get(membershipId)
        return {
            playerInfo,
            status: record?.status ?? null,
            decidedAt: record?.decidedAt ?? null,
            recountedAt: record?.recountedAt ?? null,
            ...(activity.get(membershipId) ?? noActivity)
        }
    })
}

export const getTaxiAccount = async (membershipId: bigint | string) => {
    const player = await getPlayer(membershipId)
    return player ? (await describeAccounts([player]))[0] : null
}

export const listTaxiAccounts = async () => {
    const rows = await pgReader.queryRows<{ membershipId: string }>(
        `SELECT membership_id::text AS "membershipId"
        FROM core.bot_account
        ORDER BY decided_at DESC NULLS FIRST, created_at DESC`
    )
    const players = await Promise.all(rows.map(row => getPlayer(row.membershipId)))
    return describeAccounts(players.filter((player): player is PlayerInfo => player !== null))
}

// The recount restores past runs only while the row exists, so a row goes only once nothing is left
// to restore.
export const deleteTaxiAccount = async (membershipId: bigint | string) => {
    const row = await pgAdmin.queryRow(
        `DELETE FROM core.bot_account
        WHERE membership_id = $1::bigint
            AND (status = 'candidate' OR (status = 'rejected' AND recounted_at >= decided_at))
        RETURNING membership_id`,
        { params: [membershipId] }
    )
    return row !== null
}

export const decideTaxiAccount = async (data: {
    membershipId: bigint | string
    status: "approved" | "rejected"
    decidedBy: string | null
    evidence: TaxiActivity
}) => {
    await pgAdmin.queryRow(
        `
        INSERT INTO core.bot_account (membership_id, status, decided_by, decided_at, evidence)
        VALUES ($1::bigint, $2, $3, NOW(), $4::jsonb)
        ON CONFLICT (membership_id) DO UPDATE SET
            status = EXCLUDED.status,
            decided_by = EXCLUDED.decided_by,
            decided_at = EXCLUDED.decided_at,
            evidence = EXCLUDED.evidence`,
        {
            params: [data.membershipId, data.status, data.decidedBy, JSON.stringify(data.evidence)]
        }
    )
}

export const isApprovedTaxi = async (membershipId: bigint | string) => {
    const row = await pgReader.queryRow(
        `SELECT 1 AS "approved" FROM core.bot_account
        WHERE membership_id = $1::bigint AND status = 'approved'`,
        { params: [membershipId] }
    )
    return row !== null
}
