import { getFixturePool } from "@/lib/test-fixture-db"
import { zSharedInstance } from "@/schema/components/SharedInstance"
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { z } from "zod"
import { getSharedInstances } from "./shared"

const fixtureDb = getFixturePool()

const viewer = "4611686019000001101"
const viewerAlt = "4611686019000001102"
const friend = "4611686019000001103"
const stranger = "4611686019000001104"
const players = [viewer, viewerAlt, friend, stranger]

const bothCleared = "999000001101"
const friendLeft = "999000001102"
const onViewerAlt = "999000001103"
const withoutFriend = "999000001104"
const instanceIds = [bothCleared, friendLeft, onViewerAlt, withoutFriend]

const members: [instanceId: string, membershipId: string, completed: boolean][] = [
    [bothCleared, viewer, true],
    [bothCleared, friend, true],
    [friendLeft, viewer, true],
    [friendLeft, friend, false],
    [onViewerAlt, viewerAlt, true],
    [onViewerAlt, friend, true],
    [withoutFriend, viewer, true],
    [withoutFriend, stranger, true]
]

const cleanUp = async () => {
    await fixtureDb.query(
        `DELETE FROM core.instance_player WHERE instance_id = ANY($1::bigint[])`,
        [instanceIds]
    )
    await fixtureDb.query(`DELETE FROM core.instance WHERE instance_id = ANY($1::bigint[])`, [
        instanceIds
    ])
    await fixtureDb.query(`DELETE FROM core.player WHERE membership_id = ANY($1::bigint[])`, [
        players
    ])
}

beforeAll(async () => {
    await cleanUp()

    for (const id of players) {
        await fixtureDb.query(
            `INSERT INTO core.player (membership_id, membership_type, display_name, last_seen, first_seen, clears, wfr_score, updated_at)
            VALUES ($1::bigint, 3, 'fixture_shared', NOW(), NOW(), 100, 0, NOW())`,
            [id]
        )
    }

    for (const [index, instanceId] of instanceIds.entries()) {
        await fixtureDb.query(
            `INSERT INTO core.instance (instance_id, hash, completed, fresh, flawless, player_count, date_started, date_completed, duration, platform_type)
            SELECT $1::bigint, av.hash, true, true, false, 2,
                TIMESTAMPTZ '2023-07-10 12:00:00Z' + make_interval(days => $2),
                TIMESTAMPTZ '2023-07-10 13:00:00Z' + make_interval(days => $2),
                3600, 3
            FROM definitions.activity_version av
            ORDER BY av.hash
            LIMIT 1`,
            [instanceId, index]
        )
    }

    for (const [instanceId, membershipId, completed] of members) {
        await fixtureDb.query(
            `INSERT INTO core.instance_player (instance_id, membership_id, completed, time_played_seconds)
            VALUES ($1::bigint, $2::bigint, $3, 100)`,
            [instanceId, membershipId, completed]
        )
    }
})

afterAll(cleanUp)

describe("getSharedInstances", () => {
    const summarize = async (own: string[], count = 100) =>
        (await getSharedInstances(own, [friend], { count })).map(i => [
            String(i.instanceId),
            i.clearedTogether
        ])

    test("lists only instances with both players, newest first", async () => {
        expect(await summarize([viewer])).toEqual([
            [friendLeft, false],
            [bothCleared, true]
        ])
    })

    test("counts history under the player's other account", async () => {
        expect(await summarize([viewer, viewerAlt])).toEqual([
            [onViewerAlt, true],
            [friendLeft, false],
            [bothCleared, true]
        ])
    })

    test("keeps the newest when the count cuts the list", async () => {
        expect(await summarize([viewer], 1)).toEqual([[friendLeft, false]])
    })

    test("returns rows that match the response schema", async () => {
        const rows = await getSharedInstances([viewer], [friend], { count: 100 })

        expect(z.array(zSharedInstance).safeParse(rows).success).toBe(true)
    })
})
