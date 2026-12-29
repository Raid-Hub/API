import { getClickhouseClient } from "@/integrations/clickhouse/client"
import { getFixturePool } from "@/lib/test-fixture-db"
import { zWeaponMetric } from "@/schema/components/Metrics"
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { z } from "zod"
import { getRollingWeaponMeta } from "./rolling-weapon-meta"

const CANONICAL = 4290000001
const HOLOFOIL = 4290000002
const RESKIN = 4290000003
const INSTANCE = "999000000801"
const LEVIATHAN = 2693136600 // a seeded activity hash

const fixtureDb = getFixturePool()

const removeFixtures = async () => {
    await fixtureDb.query(`DELETE FROM definitions.weapon_definition WHERE canonical_hash = $1`, [
        CANONICAL
    ])
    await getClickhouseClient().command({
        query: `DELETE FROM instance_replica WHERE instance_id = ${INSTANCE}`
    })
}

const addRun = async (version: number) => {
    const completedAt = new Date(Date.now() - 60_000).toISOString().slice(0, 19).replace("T", " ")
    const weapons: [number, number, number][] = [
        [CANONICAL, 10, 4],
        [HOLOFOIL, 10, 2],
        [HOLOFOIL, 10, 3],
        [RESKIN, 10, 2],
        [RESKIN, 10, 2],
        [RESKIN, 10, 2]
    ]
    await getClickhouseClient().insert({
        table: "instance_replica",
        format: "JSONEachRow",
        values: [
            {
                instance_id: INSTANCE,
                hash: LEVIATHAN,
                date_started: completedAt,
                date_completed: completedAt,
                version,
                players: weapons.map(([weaponHash, kills, precisionKills]) => ({
                    characters: [
                        {
                            weapons: [
                                { weapon_hash: weaponHash, kills, precision_kills: precisionKills }
                            ]
                        }
                    ]
                }))
            }
        ]
    })
}

beforeAll(async () => {
    await removeFixtures()
    // each variant has its own icon, as holofoils and reskins do
    await fixtureDb.query(
        `INSERT INTO definitions.weapon_definition
            (hash, name, icon_path, weapon_type, element, slot, ammo_type, rarity, canonical_hash)
        SELECT v.hash, 'Fixture Launcher', v.icon, 'Grenade Launcher', 'Kinetic', 'Kinetic', 'Special', 'Legendary', $1::bigint
        FROM (VALUES ($1::bigint, '/plain.jpg'), ($2::bigint, '/holofoil.jpg'), ($3::bigint, '/reskin.jpg')) AS v(hash, icon)`,
        [CANONICAL, HOLOFOIL, RESKIN]
    )
    // written twice, as when the copy rewrites a run before ClickHouse merges the older row away
    await addRun(1)
    await addRun(2)
})

afterAll(removeFixtures)

describe("getRollingWeaponMeta", () => {
    test("returns the correct shape", async () => {
        const data = await getRollingWeaponMeta({
            sort: "usage",
            count: 10
        })

        const parsed = z
            .object({
                kinetic: z.array(zWeaponMetric),
                energy: z.array(zWeaponMetric),
                power: z.array(zWeaponMetric)
            })
            .safeParse(data)
        if (!parsed.success) {
            console.error(parsed.error.errors)
            expect(parsed.error.errors).toEqual([])
        } else {
            expect(parsed.success).toBe(true)
        }
    })

    test("adds holofoil and reskin stats to the canonical weapon", async () => {
        const { kinetic } = await getRollingWeaponMeta({ sort: "usage", count: 50 })

        expect(kinetic.filter(w => [CANONICAL, HOLOFOIL, RESKIN].includes(w.hash))).toEqual([
            { hash: CANONICAL, totalUsage: 6, totalKills: 60, totalPrecisionKills: 15 }
        ])
    })
})
