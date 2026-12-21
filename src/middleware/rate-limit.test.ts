import { afterEach, describe, expect, setSystemTime, test } from "bun:test"
import express from "express"
import request from "supertest"
import { TokenBucketRateLimiter, rateLimit } from "./rate-limit"

const appWith = (limiter: TokenBucketRateLimiter) => {
    const app = express()
    app.use(rateLimit(limiter))
    app.get("/", (_, res) => void res.json({ ok: true }))
    return app
}

afterEach(() => setSystemTime())

describe("rate limiting", () => {
    test("requests past the burst get a typed 429 with Retry-After, per client", async () => {
        setSystemTime(new Date("2026-01-01T00:00:00Z"))
        const app = appWith(new TokenBucketRateLimiter("t", 2, 1, true))
        const as = (ip: string) => request(app).get("/").set("cf-connecting-ip", ip)

        expect((await as("1.1.1.1")).status).toBe(200)
        expect((await as("1.1.1.1")).status).toBe(200)
        const limited = await as("1.1.1.1")

        expect(limited.status).toBe(429)
        expect(limited.headers["retry-after"]).toBe("1")
        expect(limited.body).toMatchObject({
            success: false,
            code: "RateLimitError",
            error: { retryAfterSeconds: 1 }
        })
        expect((await as("2.2.2.2")).status).toBe(200)
    })

    test("tokens refill with time", async () => {
        setSystemTime(new Date("2026-01-01T00:00:00Z"))
        const app = appWith(new TokenBucketRateLimiter("t", 1, 1, true))
        const get = () => request(app).get("/").set("cf-connecting-ip", "3.3.3.3")

        expect((await get()).status).toBe(200)
        expect((await get()).status).toBe(429)

        setSystemTime(new Date("2026-01-01T00:00:02Z"))
        expect((await get()).status).toBe(200)
    })

    test("a disabled limiter never rejects", async () => {
        const app = appWith(new TokenBucketRateLimiter("t", 1, 1, false))

        for (let i = 0; i < 5; i++) expect((await request(app).get("/")).status).toBe(200)
    })
})
