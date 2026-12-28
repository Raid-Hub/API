import { afterAll, beforeAll, describe, expect, test } from "bun:test"

import { generateJWT } from "@/auth/jwt"
import { getFixturePool } from "@/lib/test-fixture-db"
import { expectErr, expectOk } from "@/lib/test-utils"
import { ErrorCode } from "@/schema/errors/ErrorCode"

import { playerSharedInstancesRoute } from "./shared-instances"

const fixtureDb = getFixturePool()
const viewer = "4611686019000001201"
const friend = "4611686019000001202"

const cleanUp = () =>
    fixtureDb.query(`DELETE FROM core.player WHERE membership_id IN ($1::bigint, $2::bigint)`, [
        viewer,
        friend
    ])

beforeAll(async () => {
    await cleanUp()
    await fixtureDb.query(
        `INSERT INTO core.player (membership_id, membership_type, display_name, last_seen, first_seen, clears, wfr_score, updated_at)
        VALUES ($1::bigint, 3, 'fixture_shared_route', NOW(), NOW(), 0, 0, NOW()),
               ($2::bigint, 3, 'fixture_shared_route', NOW(), NOW(), 0, 0, NOW())`,
        [viewer, friend]
    )
})

afterAll(cleanUp)

const authorization = `Bearer ${generateJWT(
    { isAdmin: false, bungieMembershipId: "123", destinyMembershipIds: [viewer] },
    600
)}`

describe("shared instances", () => {
    test("returns the list for the player's own account", async () => {
        const result = await playerSharedInstancesRoute.$mock({
            params: { membershipId: viewer },
            query: { membershipIds: friend },
            headers: { authorization }
        })

        expectOk(result)
    })

    test("refuses to search another player's history", async () => {
        const result = await playerSharedInstancesRoute.$mock({
            params: { membershipId: friend },
            query: { membershipIds: viewer },
            headers: { authorization }
        })

        expectErr(result)
        if (result.type === "err") {
            expect(result.code).toBe(ErrorCode.PlayerProtectedResourceError)
        }
    })

    test("refuses a linked account that is not the caller's", async () => {
        const result = await playerSharedInstancesRoute.$mock({
            params: { membershipId: viewer },
            query: { membershipIds: friend, linkedMembershipIds: friend },
            headers: { authorization }
        })

        expectErr(result)
        if (result.type === "err") {
            expect(result.code).toBe(ErrorCode.PlayerProtectedResourceError)
        }
    })

    test("returns 404 for a player that does not exist", async () => {
        const result = await playerSharedInstancesRoute.$mock({
            params: { membershipId: "1" },
            query: { membershipIds: friend },
            headers: { authorization }
        })

        expectErr(result)
        if (result.type === "err") {
            expect(result.code).toBe(ErrorCode.PlayerNotFoundError)
        }
    })
})
