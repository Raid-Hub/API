import { getFixturePool } from "@/lib/test-fixture-db"
import { expectErr, expectOk } from "@/lib/test-utils"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { getTaxiAccountRoute, putTaxiAccountRoute } from "./account"
import { listTaxiAccountsRoute } from "./list"

const taxi = "4611686019000000701"
const human = "4611686019000000702"
const [assisted, taxiAlone, stayed] = ["999000000701", "999000000702", "999000000703"]

const fixtureDb = getFixturePool()

const clean = async () => {
    await fixtureDb.query(`DELETE FROM core.bot_account WHERE membership_id = $1::bigint`, [taxi])
    for (const table of ["core.instance_player", "core.instance"]) {
        await fixtureDb.query(`DELETE FROM ${table} WHERE instance_id = ANY($1::bigint[])`, [
            [assisted, taxiAlone, stayed]
        ])
    }
    await fixtureDb.query(`DELETE FROM core.player WHERE membership_id = ANY($1::bigint[])`, [
        [taxi, human]
    ])
}

const addRun = async (instanceId: string, players: [string, boolean, number][]) => {
    await fixtureDb.query(
        `INSERT INTO core.instance (
            instance_id, hash, score, flawless, completed, fresh, player_count, date_started, date_completed, duration, platform_type, is_whitelisted, skull_hashes
        )
        SELECT
            $1::bigint, av.hash, 0, false, true, true, $2, NOW() - INTERVAL '20 minutes', NOW() - INTERVAL '5 minutes', 900, 3, false, ARRAY[]::bigint[]
        FROM definitions.activity_version av
        ORDER BY av.hash
        LIMIT 1`,
        [instanceId, players.length]
    )
    for (const [membershipId, completed, seconds] of players) {
        await fixtureDb.query(
            `INSERT INTO core.instance_player (
                instance_id, membership_id, completed, time_played_seconds, sherpas, is_first_clear
            ) VALUES ($1::bigint, $2::bigint, $3, $4, 0, false)`,
            [instanceId, membershipId, completed, seconds]
        )
    }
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
    test("an unregistered account shows its numbers and only the runs whose team size would change", async () => {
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

    test("an unknown membership id cannot be registered", async () => {
        const result = await putTaxiAccountRoute.$mock({
            params: { membershipId: "1111111111111111111" },
            body: { status: "approved" }
        })

        expectErr(result)
        if (result.type === "err") expect(result.code).toBe(ErrorCode.PlayerNotFoundError)
    })
})
