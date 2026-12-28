import { instanceCharacterQueue, playersQueue } from "@/integrations/rabbitmq/queues"
import { getFixturePool } from "@/lib/test-fixture-db"
import { expectOk } from "@/lib/test-utils"
import { instanceRoute } from "@/routes/instance"
import { playerProfileRoute } from "@/routes/player/membershipId/profile"
import { getInstances } from "@/services/player-instances/instances"
import { getTeammates } from "@/services/player-instances/teammates"
import { afterAll, beforeAll, describe, expect, spyOn, test } from "bun:test"

const taxi = "4611686019000000711"
const human = "4611686019000000712"
const [assisted, taxiAlone, stayed] = ["999000000711", "999000000712", "999000000713"]

const fixtureDb = getFixturePool()

const clean = async () => {
    await fixtureDb.query(`DELETE FROM core.bot_account WHERE membership_id = $1::bigint`, [taxi])
    for (const table of ["extended.instance_character", "core.instance_player", "core.instance"]) {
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
            $1::bigint, av.hash, 0, false, true, true, 1, NOW() - INTERVAL '20 minutes', NOW() - INTERVAL '5 minutes', 900, 3, false, ARRAY[]::bigint[]
        FROM definitions.activity_version av
        ORDER BY av.hash
        LIMIT 1`,
        [instanceId]
    )
    for (const [membershipId, completed, seconds] of players) {
        await fixtureDb.query(
            `INSERT INTO core.instance_player (
                instance_id, membership_id, completed, time_played_seconds, sherpas, is_first_clear
            ) VALUES ($1::bigint, $2::bigint, $3, $4, 0, false)`,
            [instanceId, membershipId, completed, seconds]
        )
        await fixtureDb.query(
            `INSERT INTO extended.instance_character (
                instance_id, membership_id, character_id, class_hash, emblem_hash, completed, score, kills, assists, deaths, precision_kills, super_kills, grenade_kills, melee_kills, time_played_seconds, start_seconds
            ) VALUES ($1::bigint, $2::bigint, 1, 0, 0, $3, 0, 0, 0, 0, 0, 0, 0, 0, $4, 0)`,
            [instanceId, membershipId, completed, seconds]
        )
    }
}

const charQueue = spyOn(instanceCharacterQueue, "sendJson")
const playerQueue = spyOn(playersQueue, "send")

beforeAll(async () => {
    charQueue.mockResolvedValue(true)
    playerQueue.mockResolvedValue(true)
    await clean()
    for (const membershipId of [taxi, human]) {
        await fixtureDb.query(
            `INSERT INTO core.player (
                membership_id, membership_type, icon_path, display_name,
                bungie_global_display_name, bungie_global_display_name_code, last_seen, first_seen,
                clears, fresh_clears, sherpas, total_time_played_seconds, sum_of_best, wfr_score,
                cheat_level, is_private, is_whitelisted, updated_at
            ) VALUES
            ($1::bigint, 3, NULL, 'fixture', 'fixture', '0711', NOW(), NOW(), 10, 10, 0, 0, NULL, 0, 0, false, false, NOW())`,
            [membershipId]
        )
    }
    await fixtureDb.query(
        `INSERT INTO core.bot_account (membership_id, status, decided_at)
        VALUES ($1::bigint, 'approved', NOW())`,
        [taxi]
    )
    await addRun(assisted, [
        [human, true, 900],
        [taxi, false, 19]
    ])
    await addRun(taxiAlone, [[taxi, false, 19]])
    await addRun(stayed, [
        [human, true, 900],
        [taxi, false, 600]
    ])
})

afterAll(async () => {
    charQueue.mockRestore()
    playerQueue.mockRestore()
    await clean()
})

const run = async (instanceId: string) => {
    const result = await instanceRoute.$mock({ params: { instanceId } })
    expectOk(result)
    if (result.type !== "ok") throw new Error("lookup failed")
    return {
        players: result.parsed.players.map(p => String(p.playerInfo.membershipId)).sort(),
        taxis: result.parsed.taxis.map(p => String(p.membershipId)),
        playerTaxiFlags: Object.fromEntries(
            result.parsed.players.map(p => [String(p.playerInfo.membershipId), p.playerInfo.isTaxi])
        ),
        taxiFlags: result.parsed.taxis.map(p => p.isTaxi)
    }
}

describe("approved taxis", () => {
    test("one that left early is named apart from the players", async () => {
        expect(await run(assisted)).toEqual({
            players: [human],
            taxis: [taxi],
            playerTaxiFlags: { [human]: false },
            taxiFlags: [true]
        })
    })

    test("one that stayed past the cut-off is still a player", async () => {
        expect(await run(stayed)).toEqual({
            players: [taxi, human].sort(),
            taxis: [],
            playerTaxiFlags: { [taxi]: true, [human]: false },
            taxiFlags: []
        })
    })

    test("a run holding only taxis keeps them as players", async () => {
        expect(await run(taxiAlone)).toEqual({
            players: [taxi],
            taxis: [],
            playerTaxiFlags: { [taxi]: true },
            taxiFlags: []
        })
    })

    test("they are not listed in another player's run search", async () => {
        const instances = await getInstances({ membershipIds: [human], count: 10 })
        const listed = instances.find(i => String(i.instanceId) === assisted)

        expect(listed?.players.map(p => String(p.membershipId))).toEqual([human])
        expect(listed?.players.map(p => p.isTaxi)).toEqual([false])
    })

    test("a run they only dropped into does not make them a teammate", async () => {
        const [teammate] = await getTeammates(human, { count: 10 })

        expect(teammate?.instanceCount).toBe(1)
    })

    test("their PlayerInfo says so, and nobody else's does", async () => {
        const isTaxi = async (membershipId: string) => {
            const result = await playerProfileRoute.$mock({ params: { membershipId } })
            expectOk(result)
            return result.type === "ok" && result.parsed.playerInfo.isTaxi
        }

        expect([await isTaxi(taxi), await isTaxi(human)]).toEqual([true, false])
    })
})
