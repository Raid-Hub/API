import type { ApiClient } from "@/auth/api-keys"
import { describe, expect, test } from "bun:test"
import express from "express"
import request from "supertest"
import { requireScope } from "./require-scope"

const appFor = (scope: string) => {
    let handlerRan = false
    const app = express()
    app.use((req, _res, next) => {
        const raw = req.headers["x-test-scopes"]
        if (raw !== undefined) {
            const client: ApiClient = {
                keyId: "k",
                description: null,
                scopes: raw === "" ? [] : raw.toString().split(",")
            }
            req.apiClient = client
        }
        next()
    })
    app.use(requireScope(scope))
    app.get("/", (_, res) => {
        handlerRan = true
        res.json({ ok: true })
    })
    return { app, ranHandler: () => handlerRan }
}

describe("requireScope", () => {
    test("a key without the scope gets a 403 and the handler never runs", async () => {
        const { app, ranHandler } = appFor("player:private")

        const res = await request(app).get("/").set("x-test-scopes", "public:read")

        expect(res.status).toBe(403)
        expect(res.body).toMatchObject({ success: false, code: "InsufficientPermissionsError" })
        expect(ranHandler()).toBe(false)
    })

    test("a key with an empty scope list is refused everywhere, so a key can be fully restricted", async () => {
        const { app } = appFor("public:read")

        expect((await request(app).get("/").set("x-test-scopes", "")).status).toBe(403)
    })

    test("a key carrying the scope passes", async () => {
        const { app } = appFor("public:read")

        expect(
            (await request(app).get("/").set("x-test-scopes", "public:read,admin:*")).status
        ).toBe(200)
    })

    test("legacy file keys and keyless callers are not scope-limited", async () => {
        const { app } = appFor("admin:*")

        expect((await request(app).get("/")).status).toBe(200)
    })
})
