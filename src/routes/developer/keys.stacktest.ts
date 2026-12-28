import { PostgresKeyDirectory } from "@/auth/api-key-directory"
import { generateJWT } from "@/auth/jwt"
import { pgAdmin, pgReader } from "@/integrations/postgres"
import { authServiceToken } from "@/lib/test-fakes/auth-service"
import { expectErr, expectOk } from "@/lib/test-utils"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { afterAll, describe, expect, test } from "bun:test"
import { createDeveloperKeyRoute, listDeveloperKeysRoute, revokeDeveloperKeyRoute } from "./keys"

const owner = "4611686019000000901"
const otherOwner = "4611686019000000902"
const appUser = "4611686019000000903"

const as = (bungieMembershipId: string) => ({
    authorization: `Bearer ${generateJWT({ isAdmin: false, bungieMembershipId, destinyMembershipIds: [] }, 600)}`
})

afterAll(async () => {
    await pgAdmin.queryRow(
        "DELETE FROM api_access.consumer WHERE owner_membership_id IN ($1::bigint, $2::bigint, $3::bigint)",
        {
            params: [owner, otherOwner, appUser]
        }
    )
})

describe("developer keys without a token", () => {
    test("every route refuses a caller who is not signed in", async () => {
        expectErr(await listDeveloperKeysRoute.$mock())
        expectErr(await createDeveloperKeyRoute.$mock({ body: { name: "x" } }))
        expectErr(await revokeDeveloperKeyRoute.$mock({ params: { keyId: "1" } }))
    })
})

const withScope = async (scope: string) => ({
    authorization: `Bearer ${await authServiceToken({ bungieMembershipId: appUser, scope })}`
})

describe("developer keys with an auth service token", () => {
    test("an app the person approved without raidhub:keys cannot list, create or revoke their keys", async () => {
        const headers = await withScope("raidhub:read raidhub:player")

        for (const result of [
            await listDeveloperKeysRoute.$mock({ headers }),
            await createDeveloperKeyRoute.$mock({ headers, body: { name: "uninvited" } }),
            await revokeDeveloperKeyRoute.$mock({ headers, params: { keyId: "1" } })
        ]) {
            expectErr(result)
            if (result.type === "err") {
                expect(result.code).toBe(ErrorCode.InsufficientPermissionsError)
            }
        }
    })

    test("a token with raidhub:keys can create, list and revoke", async () => {
        const headers = await withScope("raidhub:read raidhub:keys")

        const created = await createDeveloperKeyRoute.$mock({ headers, body: { name: "cli" } })
        expectOk(created)
        if (created.type !== "ok") return

        const listed = await listDeveloperKeysRoute.$mock({ headers })
        expectOk(listed)
        if (listed.type === "ok") {
            expect(listed.parsed.keys.map(k => k.id)).toEqual([created.parsed.id])
        }

        expectOk(
            await revokeDeveloperKeyRoute.$mock({ headers, params: { keyId: created.parsed.id } })
        )
    })
})

describe("developer keys", () => {
    test("a created key is shown once, listed without its value, and works for API calls", async () => {
        const created = await createDeveloperKeyRoute.$mock({
            headers: as(owner),
            body: { name: "my app" }
        })
        expectOk(created)
        if (created.type !== "ok") return

        const listed = await listDeveloperKeysRoute.$mock({ headers: as(owner) })
        expectOk(listed)
        if (listed.type === "ok") {
            expect(listed.parsed.keys).toHaveLength(1)
            expect(JSON.stringify(listed.parsed)).not.toContain(created.parsed.key)
            expect(listed.parsed.keys[0].prefix).toBe(created.parsed.key.slice(0, 8))
        }

        const directory = new PostgresKeyDirectory()
        await directory.refresh()
        expect(directory.authenticate(created.parsed.key, undefined)).toMatchObject({
            tier: "public",
            scopes: ["public:read"]
        })
    })

    test("a fourth active key is refused so one user cannot mint unlimited keys", async () => {
        for (let i = 0; i < 2; i++) {
            expectOk(
                await createDeveloperKeyRoute.$mock({ headers: as(owner), body: { name: `k${i}` } })
            )
        }

        const result = await createDeveloperKeyRoute.$mock({
            headers: as(owner),
            body: { name: "one too many" }
        })

        expectErr(result)
        if (result.type === "err") expect(result.code).toBe(ErrorCode.ApiKeyLimitError)
    })

    test("concurrent creates cannot race past the limit", async () => {
        await pgAdmin.queryRow(
            "DELETE FROM api_access.consumer WHERE owner_membership_id = $1::bigint",
            {
                params: [otherOwner]
            }
        )

        const results = await Promise.all(
            Array.from({ length: 6 }, (_, i) =>
                createDeveloperKeyRoute.$mock({ headers: as(otherOwner), body: { name: `r${i}` } })
            )
        )

        expect(results.filter(r => r.type === "ok")).toHaveLength(3)
    })

    test("a user cannot revoke someone else's key, and revoking frees a slot", async () => {
        const listed = await listDeveloperKeysRoute.$mock({ headers: as(owner) })
        if (listed.type !== "ok") throw new Error("list failed")
        const keyId = listed.parsed.keys[0].id

        const stolen = await revokeDeveloperKeyRoute.$mock({
            headers: as(otherOwner),
            params: { keyId }
        })
        expectErr(stolen)
        if (stolen.type === "err") expect(stolen.code).toBe(ErrorCode.ApiKeyNotFoundError)

        expectOk(await revokeDeveloperKeyRoute.$mock({ headers: as(owner), params: { keyId } }))
        expectOk(
            await createDeveloperKeyRoute.$mock({
                headers: as(owner),
                body: { name: "after revoke" }
            })
        )
    })

    test("all of a user's keys belong to one consumer, so they share a quota", async () => {
        const consumers = await pgReader.queryRow<{ count: number }>(
            `SELECT COUNT(*)::int AS count FROM api_access.consumer WHERE owner_membership_id = $1::bigint`,
            { params: [owner] }
        )

        expect(consumers!.count).toBe(1)
    })

    test("a suspended user cannot mint a new key to get around the suspension", async () => {
        await pgAdmin.queryRow(
            "UPDATE api_access.consumer SET status = 'suspended' WHERE owner_membership_id = $1::bigint",
            { params: [owner] }
        )

        const result = await createDeveloperKeyRoute.$mock({
            headers: as(owner),
            body: { name: "evade" }
        })

        expectErr(result)
        if (result.type === "err") expect(result.code).toBe(ErrorCode.InsufficientPermissionsError)
    })
})
