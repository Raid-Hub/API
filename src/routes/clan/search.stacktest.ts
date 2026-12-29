import { afterAll, beforeAll, describe, expect, test } from "bun:test"

import { getFixturePool } from "@/lib/test-fixture-db"
import { expectOk } from "@/lib/test-utils"

import { clanSearchRoute } from "./search"

const fixtureDb = getFixturePool()
const clans = [
    { groupId: "900000000000000801", name: "The RhClanFix Vault", callSign: "AAAA" },
    { groupId: "900000000000000802", name: "RhClanFix Raiders", callSign: "BBBB" },
    { groupId: "900000000000000803", name: "RhClanFix", callSign: "CCCC" },
    { groupId: "900000000000000804", name: "Unrelated", callSign: "RhClanFix" }
]
const groupIds = clans.map(c => c.groupId)

const removeFixtures = () =>
    fixtureDb.query(`DELETE FROM clan.clan WHERE group_id = ANY($1::bigint[])`, [groupIds])

beforeAll(async () => {
    await removeFixtures()
    for (const clan of clans) {
        await fixtureDb.query(
            `INSERT INTO clan.clan (group_id, name, motto, call_sign, clan_banner_data, updated_at)
            VALUES ($1::bigint, $2, '', $3, $4::jsonb, NOW())`,
            [
                clan.groupId,
                clan.name,
                clan.callSign,
                JSON.stringify({
                    decalId: 1,
                    decalColorId: 1,
                    decalBackgroundColorId: 1,
                    gonfalonId: 1,
                    gonfalonColorId: 1,
                    gonfalonDetailId: 1,
                    gonfalonDetailColorId: 1
                })
            ]
        )
    }
})

afterAll(async () => {
    await removeFixtures()
})

describe("clan search 200", () => {
    const names = async (query: string) => {
        const result = await clanSearchRoute.$mock({ query: { query } })

        expectOk(result)
        return result.type === "ok" ? result.parsed.results.map(c => c.name) : []
    }

    test("matches names in any case, exact then prefix then substring, never call signs", async () => {
        expect(await names("rhclanfix")).toEqual([
            "RhClanFix",
            "RhClanFix Raiders",
            "The RhClanFix Vault"
        ])
    })

    test("treats wildcard characters as text", async () => {
        expect(await names("RhClan%")).toEqual([])
    })
})
