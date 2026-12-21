import type { ApiClient } from "@/auth/api-keys"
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

describe("tier budgets", () => {
    const clientWith = (keyId: string, perMinute: number): ApiClient => ({
        keyId,
        description: null,
        limits: { requestsPerMinute: perMinute, heavyRequestsPerMinute: perMinute }
    })

    const appFor = (limiter: TokenBucketRateLimiter, options = {}) => {
        const app = express()
        app.use((req, _res, next) => {
            const keyId = req.headers["x-test-key"]?.toString()
            if (keyId) req.apiClient = clientWith(keyId, keyId === "slow" ? 6 : 6000)
            next()
        })
        app.use(rateLimit(limiter, { budget: "requestsPerMinute", ...options }))
        app.get("/", (_, res) => void res.json({ ok: true }))
        return app
    }

    test("a key on a small budget is throttled to its tier rate without affecting other keys", async () => {
        setSystemTime(new Date("2026-01-01T00:00:00Z"))
        const app = appFor(new TokenBucketRateLimiter("t", 1, 10, true))
        const as = (key: string) => request(app).get("/").set("x-test-key", key)

        expect((await as("slow")).status).toBe(200)
        const limited = await as("slow")
        expect(limited.status).toBe(429)
        // 6 per minute is one token every 10 seconds
        expect(limited.headers["retry-after"]).toBe("10")
        expect((await as("fast")).status).toBe(200)

        setSystemTime(new Date("2026-01-01T00:00:11Z"))
        expect((await as("slow")).status).toBe(200)
    })

    test("callers without tier limits are skipped by a tier-only limiter", async () => {
        const app = appFor(new TokenBucketRateLimiter("t", 1, 0.001, true), {
            skipWithoutTier: true
        })

        for (let i = 0; i < 4; i++) expect((await request(app).get("/")).status).toBe(200)
    })

    test("two keys of one consumer share a single budget so extra keys do not multiply the quota", async () => {
        setSystemTime(new Date("2026-01-01T00:00:00Z"))
        const limiter = new TokenBucketRateLimiter("t", 1, 10, true)
        const app = express()
        app.use((req, _res, next) => {
            const keyId = req.headers["x-test-key"]!.toString()
            req.apiClient = { ...clientWith(keyId, 6), consumerId: "42" }
            next()
        })
        app.use(rateLimit(limiter, { budget: "requestsPerMinute" }))
        app.get("/", (_, res) => void res.json({ ok: true }))

        expect((await request(app).get("/").set("x-test-key", "first")).status).toBe(200)
        expect((await request(app).get("/").set("x-test-key", "second")).status).toBe(429)
    })
})
