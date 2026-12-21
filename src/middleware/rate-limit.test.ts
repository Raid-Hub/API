import type { ApiClient } from "@/auth/api-keys"
import { afterEach, describe, expect, setSystemTime, test } from "bun:test"
import express from "express"
import request from "supertest"
import { TokenBucketRateLimiter, rateLimit } from "./rate-limit"

const clientWith = (keyId: string, perMinute: number, consumerId?: string): ApiClient => ({
    keyId,
    description: null,
    consumerId,
    limits: { requestsPerMinute: perMinute, heavyRequestsPerMinute: perMinute }
})

const appFor = (limiter: TokenBucketRateLimiter, clientFor: (key: string) => ApiClient | null) => {
    const app = express()
    app.use((req, _res, next) => {
        const key = req.headers["x-test-key"]?.toString()
        const client = key ? clientFor(key) : null
        if (client) req.apiClient = client
        next()
    })
    app.use(rateLimit(limiter, "requestsPerMinute"))
    app.get("/", (_, res) => void res.json({ ok: true }))
    return app
}

afterEach(() => setSystemTime())

describe("tier rate limiting", () => {
    test("a key on a small budget gets a typed 429 with the right Retry-After while other keys are unaffected", async () => {
        setSystemTime(new Date("2026-01-01T00:00:00Z"))
        const app = appFor(new TokenBucketRateLimiter("t", 1, true), key =>
            clientWith(key, key === "slow" ? 6 : 6000)
        )
        const as = (key: string) => request(app).get("/").set("x-test-key", key)

        expect((await as("slow")).status).toBe(200)
        const limited = await as("slow")

        expect(limited.status).toBe(429)
        // 6 per minute is one token every 10 seconds
        expect(limited.headers["retry-after"]).toBe("10")
        expect(limited.body).toMatchObject({
            success: false,
            code: "RateLimitError",
            error: { retryAfterSeconds: 10 }
        })
        expect((await as("fast")).status).toBe(200)
    })

    test("tokens refill with time", async () => {
        setSystemTime(new Date("2026-01-01T00:00:00Z"))
        const app = appFor(new TokenBucketRateLimiter("t", 1, true), key => clientWith(key, 6))
        const get = () => request(app).get("/").set("x-test-key", "k")

        expect((await get()).status).toBe(200)
        expect((await get()).status).toBe(429)

        setSystemTime(new Date("2026-01-01T00:00:11Z"))
        expect((await get()).status).toBe(200)
    })

    test("two keys of one consumer share one budget so extra keys do not multiply the quota", async () => {
        setSystemTime(new Date("2026-01-01T00:00:00Z"))
        const app = appFor(new TokenBucketRateLimiter("t", 1, true), key =>
            clientWith(key, 6, "42")
        )

        expect((await request(app).get("/").set("x-test-key", "first")).status).toBe(200)
        expect((await request(app).get("/").set("x-test-key", "second")).status).toBe(429)
    })

    test("callers without tier limits, such as legacy file keys or no key, are never limited", async () => {
        const app = appFor(new TokenBucketRateLimiter("t", 1, true), key =>
            key === "legacy" ? { keyId: "l", description: null } : null
        )

        for (let i = 0; i < 4; i++) {
            expect((await request(app).get("/").set("x-test-key", "legacy")).status).toBe(200)
            expect((await request(app).get("/")).status).toBe(200)
        }
    })

    test("a disabled limiter never rejects", async () => {
        const app = appFor(new TokenBucketRateLimiter("t", 1, false), key => clientWith(key, 6))

        for (let i = 0; i < 4; i++) {
            expect((await request(app).get("/").set("x-test-key", "k")).status).toBe(200)
        }
    })
})
