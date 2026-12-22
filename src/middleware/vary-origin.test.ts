import { describe, expect, test } from "bun:test"
import compression from "compression"
import express from "express"
import request from "supertest"
import { ApiKeyStore, createVerifyApiKey } from "../auth/api-keys"
import { cacheControl } from "./cache-control"
import { varyOrigin } from "./vary-origin"

const store = ApiKeyStore.from([{ key: "any-key", origin: "*" }])

const buildApp = () => {
    const app = express()
    app.use(
        varyOrigin,
        createVerifyApiKey(Promise.resolve(store)),
        compression({ threshold: 0 }),
        express
            .Router()
            .get("/cached", cacheControl(30), (_req, res) => void res.json({ ok: true })),
        express.Router().get("/uncached", (_req, res) => void res.json({ ok: true }))
    )
    return app
}

const withProd = async <T>(run: () => Promise<T>): Promise<T> => {
    const original = process.env.PROD
    process.env.PROD = "true"
    try {
        return await run()
    } finally {
        if (original === undefined) delete process.env.PROD
        else process.env.PROD = original
    }
}

const varyTokens = (vary: string | undefined) => (vary ?? "").split(",").map(token => token.trim())

describe("Vary: Origin on reflected CORS responses", () => {
    test("each origin is reflected and the response varies on Origin so caches cannot cross them", () =>
        withProd(async () => {
            const app = buildApp()

            for (const origin of ["http://localhost:3001", "http://localhost:3002"]) {
                for (const path of ["/cached", "/uncached"]) {
                    const res = await request(app)
                        .get(path)
                        .set("x-api-key", "any-key")
                        .set("Origin", origin)
                        .set("Accept-Encoding", "gzip")

                    expect(res.status).toBe(200)
                    expect(res.headers["access-control-allow-origin"]).toBe(origin)
                    expect(varyTokens(res.headers.vary)).toContain("Origin")
                }
            }
        }))

    test("Vary keeps Accept-Encoding from compression alongside Origin", () =>
        withProd(async () => {
            const res = await request(buildApp())
                .get("/uncached")
                .set("x-api-key", "any-key")
                .set("Origin", "http://localhost:3001")
                .set("Accept-Encoding", "gzip")

            expect(res.headers["content-encoding"]).toBe("gzip")
            expect(varyTokens(res.headers.vary)).toEqual(
                expect.arrayContaining(["Origin", "Accept-Encoding"])
            )
        }))

    test("a rejected key still varies on Origin so a 401 is not replayed to another origin", () =>
        withProd(async () => {
            const res = await request(buildApp())
                .get("/cached")
                .set("x-api-key", "wrong")
                .set("Origin", "http://localhost:3001")

            expect(res.status).toBe(401)
            expect(varyTokens(res.headers.vary)).toContain("Origin")
        }))
})
