import { getFixturePool } from "@/lib/test-fixture-db"
import { expectOk } from "@/lib/test-utils"
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { manifestSealsRoute } from "./manifestSeals"

const fixtureDb = getFixturePool()
const key = "stacktest-seal"

describe("manifest seals", () => {
    const deleteFixture = () =>
        fixtureDb.query(`DELETE FROM definitions.seal_definition WHERE key = $1`, [key])

    beforeAll(async () => {
        await deleteFixture()
        await fixtureDb.query(
            `INSERT INTO definitions.seal_definition (key, activity_ids, node_hash)
            VALUES ($1, '{15,16}', 3954661385)`,
            [key]
        )
        await fixtureDb.query(
            `INSERT INTO definitions.seal_catalog
                (seal_key, language, record_hash, title, icon_path, is_legacy, triumphs)
            VALUES ($1, 'es', 3137935313, 'Atemporal', '/seal.png', false,
                '[{"hash": 4000000000, "section": "seal", "name": "n", "description": "d",
                   "icon": "", "objectives": {"3000000000": "Abismo"}}]')`,
            [key]
        )
    })

    afterAll(deleteFixture)

    test("serves the requested language with its triumphs", async () => {
        const result = await manifestSealsRoute.$mock({ query: { language: "es" } })

        expectOk(result)
        if (result.type === "ok") {
            const seal = result.parsed.seals.find(s => s.key === key)
            expect([seal?.activityIds, seal?.triumphs]).toEqual([[15, 16], [4000000000]])
            expect(result.parsed.triumphs[4000000000].objectives[3000000000]).toBe("Abismo")
        }
    })

    test("leaves out a seal with no catalogue in the language", async () => {
        const result = await manifestSealsRoute.$mock({ query: { language: "en" } })

        expectOk(result)
        if (result.type === "ok") {
            expect(result.parsed.seals.map(s => s.key)).not.toContain(key)
        }
    })
})
