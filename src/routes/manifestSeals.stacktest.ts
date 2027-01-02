import { getFixturePool } from "@/lib/test-fixture-db"
import { expectOk } from "@/lib/test-utils"
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { manifestSealsRoute } from "./manifestSeals"

const fixtureDb = getFixturePool()
const key = "stacktest-seal"
const unfilledKey = "stacktest-seal-unfilled"

describe("manifest seals", () => {
    const deleteFixture = () =>
        fixtureDb.query(`DELETE FROM definitions.seal_definition WHERE key = ANY($1)`, [
            [key, unfilledKey]
        ])

    beforeAll(async () => {
        await deleteFixture()
        await fixtureDb.query(
            `INSERT INTO definitions.seal_definition (key, activity_ids, node_hash)
            VALUES ($1, '{15,16}', 1), ($2, '{15}', 2)`,
            [key, unfilledKey]
        )
        await fixtureDb.query(
            `UPDATE definitions.seal_definition SET record_hash = 3137935313, title = 'Atemporal',
                icon_path = '/seal.png', is_legacy = false,
                triumph_hashes = '{4000000000}', other_triumph_hashes = '{}'
            WHERE key = $1`,
            [key]
        )
    })

    afterAll(deleteFixture)

    test("serves hashes past the signed 32 bit range as positive numbers", async () => {
        const result = await manifestSealsRoute.$mock({})

        expectOk(result)
        if (result.type === "ok") {
            const seal = result.parsed.seals.find(s => s.key === key)
            expect([seal?.recordHash, seal?.triumphs]).toEqual([3137935313, [4000000000]])
        }
    })

    test("leaves out a seal Services has not filled", async () => {
        const result = await manifestSealsRoute.$mock({})

        expectOk(result)
        if (result.type === "ok") {
            expect(result.parsed.seals.map(s => s.key)).not.toContain(unfilledKey)
        }
    })
})
