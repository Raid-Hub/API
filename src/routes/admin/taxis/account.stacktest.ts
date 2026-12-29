import { getClickhouseClient } from "@/integrations/clickhouse/client"
import { getFixturePool } from "@/lib/test-fixture-db"
import { expectErr, expectOk } from "@/lib/test-utils"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { deleteTaxiAccountRoute, getTaxiAccountRoute, putTaxiAccountRoute } from "./account"
import { listTaxiAccountsRoute } from "./list"

const taxi = "4611686019000000701"
const human = "4611686019000000702"
const [assisted, taxiAlone, stayed, longAgo] = [
    "999000000701",
    "999000000702",
    "999000000703",
    "999000000704"
]

const fixtureDb = getFixturePool()

const clean = async () => {
    await fixtureDb.query(`DELETE FROM core.bot_account WHERE membership_id = $1::bigint`, [taxi])
    await getClickhouseClient().command({
        query: `DELETE FROM instance_replica WHERE instance_id IN (${[assisted, taxiAlone, stayed, longAgo]})`
    })
    await fixtureDb.query(`DELETE FROM core.player WHERE membership_id = ANY($1::bigint[])`, [
        [taxi, human]
    ])
}

const addRun = async (instanceId: string, players: [string, boolean, number][], daysAgo = 1) => {
    const completedAt = new Date(Date.now() - daysAgo * 86_400_000)
        .toISOString()
        .slice(0, 19)
        .replace("T", " ")
    await getClickhouseClient().insert({
        table: "instance_replica",
        format: "JSONEachRow",
        values: [
            {
                instance_id: instanceId,
                date_started: completedAt,
                date_completed: completedAt,
                players: players.map(([membershipId, completed, seconds]) => ({
                    membership_id: membershipId,
                    completed: Number(completed),
                    time_played_seconds: seconds
                }))
            }
        ]
    })
}

beforeAll(async () => {
    await clean()
    for (const membershipId of [taxi, human]) {
        await fixtureDb.query(
            `INSERT INTO core.player (
                membership_id, membership_type, icon_path, display_name,
                bungie_global_display_name, bungie_global_display_name_code, last_seen, first_seen,
                clears, fresh_clears, sherpas, total_time_played_seconds, sum_of_best, wfr_score,
                cheat_level, is_private, is_whitelisted, updated_at
            ) VALUES
            ($1::bigint, 3, NULL, 'fixture_taxi', 'fixture_taxi', '0701', NOW(), NOW(), 10, 10, 0, 0, NULL, 0, 0, false, false, NOW())`,
            [membershipId]
        )
    }
    await addRun(assisted, [
        [human, true, 900],
        [taxi, false, 19]
    ])
    await addRun(taxiAlone, [[taxi, false, 19]])
    // The copy can write a run again before ClickHouse merges the older row away.
    await addRun(taxiAlone, [[taxi, false, 19]])
    await addRun(longAgo, [[taxi, false, 19]], 45)
    await addRun(stayed, [
        [human, true, 900],
        [taxi, true, 600]
    ])
})

afterAll(clean)

const account = async () => {
    const result = await getTaxiAccountRoute.$mock({ params: { membershipId: taxi } })
    expectOk(result)
    if (result.type !== "ok") throw new Error("lookup failed")
    return result.parsed
}

const decide = async (status: "approved" | "rejected") => {
    expectOk(await putTaxiAccountRoute.$mock({ params: { membershipId: taxi }, body: { status } }))
}

describe("taxi accounts", () => {
    test("an unregistered account shows its last 30 days and only the runs whose team size would change", async () => {
        const preview = await account()

        expect(preview.status).toBeNull()
        expect(preview).toMatchObject({
            runs: 3,
            completions: 1,
            medianSecondsPlayed: 19,
            affectedRuns: 1
        })
    })

    test("approving lists the account, and removing it keeps the row so past runs get restored", async () => {
        await decide("approved")
        const approved = await account()
        expect(approved.status).toBe("approved")

        await decide("rejected")
        const listed = await listTaxiAccountsRoute.$mock()
        expectOk(listed)
        if (listed.type !== "ok") return
        const row = listed.parsed.accounts.find(a => String(a.playerInfo.membershipId) === taxi)
        expect(row?.status).toBe("rejected")
        expect(row!.decidedAt!.getTime()).toBeGreaterThan(approved.decidedAt!.getTime())
    })

    test("an approved or not yet recounted account cannot be deleted, so past runs still get restored", async () => {
        for (const status of ["approved", "rejected"] as const) {
            await decide(status)

            const result = await deleteTaxiAccountRoute.$mock({ params: { membershipId: taxi } })

            expectErr(result)
            if (result.type === "err") expect(result.code).toBe(ErrorCode.TaxiAccountInUseError)
            expect((await account()).status).toBe(status)
        }
    })

    test("deleting a recounted rejection removes the account from the list", async () => {
        await decide("rejected")
        await fixtureDb.query(
            `UPDATE core.bot_account SET recounted_at = NOW() WHERE membership_id = $1::bigint`,
            [taxi]
        )

        const result = await deleteTaxiAccountRoute.$mock({ params: { membershipId: taxi } })

        expectOk(result)
        expect((await account()).status).toBeNull()
    })

    test("a candidate can be deleted without being decided", async () => {
        await fixtureDb.query(
            `INSERT INTO core.bot_account (membership_id, status) VALUES ($1::bigint, 'candidate')`,
            [taxi]
        )

        expectOk(await deleteTaxiAccountRoute.$mock({ params: { membershipId: taxi } }))
        expect((await account()).status).toBeNull()
    })

    test("an unknown membership id cannot be registered", async () => {
        const result = await putTaxiAccountRoute.$mock({
            params: { membershipId: "1111111111111111111" },
            body: { status: "approved" }
        })

        expectErr(result)
        if (result.type === "err") expect(result.code).toBe(ErrorCode.PlayerNotFoundError)
    })
})
