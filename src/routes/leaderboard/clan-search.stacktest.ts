import { afterAll, beforeAll, describe, expect, test } from "bun:test"

import { getFixturePool } from "@/lib/test-fixture-db"
import { expectErr, expectOk } from "@/lib/test-utils"
import { ErrorCode } from "@/schema/errors/ErrorCode"

import { clanLeaderboardRoute } from "./clan"

const fixtureDb = getFixturePool()
// Two clans with the same single member tie on every column
const groupIds = ["900000000000000811", "900000000000000812"]
const membershipId = "4611686019000000811"

const refresh = () => fixtureDb.query(`REFRESH MATERIALIZED VIEW leaderboard.clan_leaderboard`)

const removeFixtures = async () => {
    await fixtureDb.query(`DELETE FROM clan.clan_members WHERE group_id = ANY($1::bigint[])`, [
        groupIds
    ])
    await fixtureDb.query(`DELETE FROM clan.clan WHERE group_id = ANY($1::bigint[])`, [groupIds])
    await fixtureDb.query(`DELETE FROM core.player WHERE membership_id = $1::bigint`, [
        membershipId
    ])
}

beforeAll(async () => {
    await removeFixtures()
    await fixtureDb.query(
        `INSERT INTO core.player (
            membership_id, membership_type, icon_path, display_name,
            bungie_global_display_name, bungie_global_display_name_code, last_seen, first_seen,
            clears, fresh_clears, sherpas, total_time_played_seconds, sum_of_best, wfr_score,
            cheat_level, is_private, is_whitelisted, updated_at
        ) VALUES
        ($1::bigint, 3, NULL, 'RhClanPosFixture', 'RhClanPosFixture', '8811', NOW(), NOW(), 1, 1, 0, 100, 100, 0, 0, false, false, NOW())`,
        [membershipId]
    )
    for (const groupId of groupIds) {
        await fixtureDb.query(
            `INSERT INTO clan.clan (group_id, name, motto, call_sign, clan_banner_data, updated_at)
            VALUES ($1::bigint, 'RhClanPos', '', 'POS', $2::jsonb, NOW())`,
            [
                groupId,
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
        await fixtureDb.query(
            `INSERT INTO clan.clan_members (group_id, membership_id) VALUES ($1::bigint, $2::bigint)`,
            [groupId, membershipId]
        )
    }
    await refresh()
})

afterAll(async () => {
    await removeFixtures()
    await refresh()
})

describe("clan leaderboard search", () => {
    const leaderboard = async (query: Record<string, unknown>) => {
        const result = await clanLeaderboardRoute.$mock({
            query: { column: "clears", count: 10, ...query }
        })

        return result
    }

    test("returns the page holding the clan, ties included", async () => {
        for (const groupId of groupIds) {
            const found = await leaderboard({ search: groupId })
            expectOk(found)
            if (found.type !== "ok") return
            const { page, entries } = found.parsed
            expect(entries.map(e => String(e.clan.groupId))).toContain(groupId)

            const plain = await leaderboard({ page })
            expectOk(plain)
            if (plain.type !== "ok") return
            expect(plain.parsed.entries).toEqual(entries)
        }
    })

    test("fails for a clan that is not on the leaderboard", async () => {
        const result = await leaderboard({ search: "900000000000000819" })

        expectErr(result)
        if (result.type === "err") {
            expect(result.code).toBe(ErrorCode.ClanNotOnLeaderboardError)
        }
    })
})
