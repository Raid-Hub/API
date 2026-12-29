import * as auditLog from "@/lib/audit/audit-log"
import { expectErr, expectOk } from "@/lib/test-utils"
import { TokenBucketRateLimiter } from "@/middleware/rate-limit"
import { afterEach, beforeEach, describe, expect, setSystemTime, spyOn, test } from "bun:test"
import express from "express"
import jwt from "jsonwebtoken"
import request from "supertest"
import { adminAuthorizationRoute, createAdminAuthorizationRoute } from "./admin"

describe("authorize 200", () => {
    test("admin", async () => {
        const result = await adminAuthorizationRoute.$mock({
            body: {
                adminClientSecret: process.env.ADMIN_CLIENT_SECRET,
                bungieMembershipId: "1234567890"
            }
        })

        expectOk(result)

        if (result.type === "ok") {
            jwt.verify(result.parsed.value, process.env.JWT_SECRET, (err, result) => {
                expect(err).toBeNull()
                expect(result).toMatchObject({
                    isAdmin: true,
                    bungieMembershipId: "1234567890",
                    destinyMembershipIds: []
                })
            })
        }
    })
})

describe("authorize 403", () => {
    test("bad key", async () => {
        const result = await adminAuthorizationRoute.$mock({
            body: {
                adminClientSecret: "35djfnsadf2933451241",
                bungieMembershipId: "1234567890"
            }
        })

        expectErr(result)
    })
})

describe("admin authorization over HTTP", () => {
    let auditSpy: ReturnType<typeof spyOn<typeof auditLog, "writeAuditLog">>

    beforeEach(() => {
        auditSpy = spyOn(auditLog, "writeAuditLog").mockImplementation(() => {})
        setSystemTime(new Date("2026-01-01T00:00:00Z"))
    })

    afterEach(() => {
        auditSpy.mockRestore()
        setSystemTime()
    })

    const appFor = (burst: number) => {
        const app = express()
        app.use(express.json())
        app.use((req, _res, next) => {
            const keyId = req.headers["x-test-key"]?.toString()
            if (keyId) req.apiClient = { keyId, description: null }
            next()
        })
        app.use(
            "/authorize/admin",
            createAdminAuthorizationRoute(new TokenBucketRateLimiter("t", burst, true)).mountable
        )
        return app
    }

    const attempt = (app: express.Express, adminClientSecret: string, keyId = "site") =>
        request(app)
            .post("/authorize/admin")
            .set("x-test-key", keyId)
            .send({ bungieMembershipId: "1234567890", adminClientSecret })

    test("stops answering guesses from a key once its attempts are spent, even a correct one", async () => {
        const app = appFor(3)
        for (let i = 0; i < 3; i++) {
            expect((await attempt(app, "wrong")).status).toBe(403)
        }

        const limited = await attempt(app, process.env.ADMIN_CLIENT_SECRET)

        expect(limited.status).toBe(429)
        // 10 per minute is one attempt every 6 seconds
        expect(limited.headers["retry-after"]).toBe("6")
        expect(limited.body.response).toBeUndefined()
    })

    test("one key spending its attempts does not lock out another", async () => {
        const app = appFor(1)
        await attempt(app, "wrong", "guesser")

        expect((await attempt(app, process.env.ADMIN_CLIENT_SECRET, "site")).status).toBe(200)
    })

    test("records a failed guess with the calling key and without the guessed secret", async () => {
        await attempt(appFor(3), "guess-123", "guesser")

        expect(auditSpy).toHaveBeenCalledTimes(1)
        const record = auditSpy.mock.calls[0][0]
        expect(record.action).toBe("auth.admin.authorize")
        expect(record.apiKeyId).toBe("guesser")
        expect(record.outcome).toBe("failure")
        expect(record.errorCode).toBe("InvalidClientSecretError")
        expect(JSON.stringify(record)).not.toContain("guess-123")
    })

    test("records who an admin token was issued to without the secret or the token", async () => {
        const res = await attempt(appFor(3), process.env.ADMIN_CLIENT_SECRET)

        const record = auditSpy.mock.calls[0][0]
        expect(record.outcome).toBe("success")
        expect(record.request?.bungieMembershipId).toBe("1234567890")
        expect(JSON.stringify(record)).not.toContain(process.env.ADMIN_CLIENT_SECRET)
        expect(JSON.stringify(record)).not.toContain(res.body.response.value)
    })
})
