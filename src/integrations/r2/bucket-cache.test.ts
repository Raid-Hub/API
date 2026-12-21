import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test"

process.env.R2_ENDPOINT ??= "http://localhost"
process.env.R2_ACCESS_KEY_ID ??= "test"
process.env.R2_SECRET_ACCESS_KEY ??= "test"
process.env.R2_BUCKET ??= "test"

const { BucketCache } = await import("./index")

const clock = jest as unknown as {
    useFakeTimers(): void
    useRealTimers(): void
    advanceTimersByTime(ms: number): void
}

describe("BucketCache", () => {
    beforeEach(() => clock.useFakeTimers())
    afterEach(() => clock.useRealTimers())

    test("each key expires on its own ttl even when another key is set later", () => {
        const cache = new BucketCache(1000)

        cache.set("a", ["a1"])
        clock.advanceTimersByTime(500)
        cache.set("b", ["b1"])
        clock.advanceTimersByTime(600)

        expect(cache.has("a")).toBe(false)
        expect(cache.has("b")).toBe(true)

        clock.advanceTimersByTime(500)
        expect(cache.has("b")).toBe(false)
    })
})
