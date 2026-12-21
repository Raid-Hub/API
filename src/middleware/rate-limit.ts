import type { ApiClient } from "@/auth/api-keys"
import { httpRateLimitedCounter } from "@/integrations/prometheus/metrics"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { RateLimitError } from "@/schema/errors/RateLimitError"
import { RequestHandler } from "express"

type Bucket = { tokens: number; updatedAt: number }

export class TokenBucketRateLimiter {
    private readonly buckets = new Map<string, Bucket>()
    private static readonly MAX_TRACKED_KEYS = 100_000
    private static readonly EVICT_BATCH = 10_000

    constructor(
        readonly name: string,
        private readonly capacity: number,
        readonly enabled: boolean = !!process.env.PROD
    ) {}

    /** Takes one token for the key, refilling at perMinute, or reports how long until one is available. */
    take(
        key: string,
        perMinute: number
    ): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
        const refillPerSecond = perMinute / 60
        const now = Date.now()
        const bucket = this.buckets.get(key) ?? { tokens: this.capacity, updatedAt: now }

        bucket.tokens = Math.min(
            this.capacity,
            bucket.tokens + ((now - bucket.updatedAt) / 1000) * refillPerSecond
        )
        bucket.updatedAt = now

        const allowed = bucket.tokens >= 1
        if (allowed) bucket.tokens -= 1

        // Re-inserting keeps the map ordered by last use, so the oldest entries are at the front.
        this.buckets.delete(key)
        this.evictIfFull()
        this.buckets.set(key, bucket)

        return allowed
            ? { allowed: true }
            : {
                  allowed: false,
                  retryAfterSeconds: Math.max(1, Math.ceil((1 - bucket.tokens) / refillPerSecond))
              }
    }

    private evictIfFull() {
        if (this.buckets.size < TokenBucketRateLimiter.MAX_TRACKED_KEYS) return
        let removed = 0
        for (const key of this.buckets.keys()) {
            this.buckets.delete(key)
            if (++removed >= TokenBucketRateLimiter.EVICT_BATCH) break
        }
    }
}

/** A consumer's keys share one budget, so extra keys cannot multiply a quota. */
const bucketKey = (client: ApiClient) =>
    client.consumerId ? `consumer:${client.consumerId}` : `key:${client.keyId}`

type Budget = "requestsPerMinute" | "heavyRequestsPerMinute"

/**
 * Applies the tier's per-minute budget to callers authenticated with a stored key. Callers
 * without tier limits, such as legacy file keys, are not limited.
 */
export const rateLimit = <P, S, B, Q>(
    limiter: TokenBucketRateLimiter,
    budget: Budget
): RequestHandler<P, S, B, Q> => {
    return (req, res, next) => {
        const perMinute = req.apiClient?.limits?.[budget]
        if (!limiter.enabled || perMinute === undefined) return next()

        const result = limiter.take(bucketKey(req.apiClient!), perMinute)
        if (result.allowed) return next()

        httpRateLimitedCounter.labels(limiter.name).inc()
        const body: RateLimitError = {
            minted: new Date(),
            success: false,
            code: ErrorCode.RateLimitError,
            error: {
                message: "Too many requests",
                retryAfterSeconds: result.retryAfterSeconds
            }
        }
        res.set("Retry-After", String(result.retryAfterSeconds))
        res.status(429).json(body as unknown as S)
    }
}

/** Every request on a stored key, at the tier's rate with a burst of 120. */
export const clientLimiter = new TokenBucketRateLimiter("client", 120)

/** Routes that run unbounded-history SQL (teammates, instances, history, clan stats), burst of 20. */
export const heavyLimiter = new TokenBucketRateLimiter("heavy", 20)
