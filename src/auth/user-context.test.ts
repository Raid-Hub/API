import { testAuthService } from "@/lib/test-fakes/auth-service"
import { describe, expect, test } from "bun:test"
import { authFromHeaders } from "./user-context"

describe("authFromHeaders", () => {
    test("returns undefined when Authorization is missing", async () => {
        expect(await authFromHeaders({})).toBeUndefined()
    })

    test("returns undefined for non-Bearer scheme", async () => {
        expect(await authFromHeaders({ authorization: "Basic abc" })).toBeUndefined()
    })

    test("returns undefined for invalid JWT", async () => {
        expect(await authFromHeaders({ authorization: "Bearer not-a-jwt" })).toBeUndefined()
    })

    test("parses a Bearer access token into auth context", async () => {
        const token = testAuthService.token({
            isAdmin: true,
            bungieMembershipId: "999",
            destinyMembershipIds: ["1", "2"]
        })

        expect(await authFromHeaders({ authorization: `Bearer ${token}` })).toMatchObject({
            isAdmin: true,
            bungieMembershipId: "999",
            destinyMembershipIds: ["1", "2"]
        })
    })

    test("uses first header value when authorization is an array", async () => {
        const token = testAuthService.token({
            isAdmin: false,
            bungieMembershipId: "1",
            destinyMembershipIds: []
        })
        const auth = await authFromHeaders({
            authorization: [`Bearer ${token}`, "ignored"]
        } as unknown as Parameters<typeof authFromHeaders>[0])

        expect(auth?.bungieMembershipId).toBe("1")
    })

    test("a token signed with the retired shared secret no longer authenticates", async () => {
        const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString(
            "base64url"
        )
        const body = Buffer.from(
            JSON.stringify({ isAdmin: true, bungieMembershipId: "1", destinyMembershipIds: [] })
        ).toString("base64url")

        expect(
            await authFromHeaders({ authorization: `Bearer ${header}.${body}.sig` })
        ).toBeUndefined()
    })
})
