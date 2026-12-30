import { getFixturePool } from "@/lib/test-fixture-db"
import { expectOk } from "@/lib/test-utils"
import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { manifestRoute } from "./manifest"

const fixtureDb = getFixturePool()

test("manifest 200", async () => {
    const result = await manifestRoute.$mock()

    expectOk(result)
})

test("manifest names seasons from the season table, not from Bungie", async () => {
    const result = await manifestRoute.$mock()

    expectOk(result)
    if (result.type === "ok") {
        expect(result.parsed.seasons[0].name).toBe("Red War")
    }
})

describe("manifest modifiers", () => {
    const hash = 3999999999
    const deleteFixture = () =>
        fixtureDb.query(`DELETE FROM definitions.activity_modifier_definition WHERE hash = $1`, [
            hash
        ])

    beforeAll(async () => {
        await deleteFixture()
        await fixtureDb.query(
            `INSERT INTO definitions.activity_modifier_definition (hash, name, description, icon_path)
            VALUES ($1, 'Retired Modifier', 'No longer in the Bungie manifest.', NULL)`,
            [hash]
        )
    })

    afterAll(deleteFixture)

    test("names a stored modifier, including one without an icon", async () => {
        const result = await manifestRoute.$mock()

        expectOk(result)
        if (result.type === "ok") {
            expect(result.parsed.modifiers).toContainEqual({
                hash,
                name: "Retired Modifier",
                description: "No longer in the Bungie manifest.",
                iconPath: null
            })
        }
    })
})
