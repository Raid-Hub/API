import type { ApiClient } from "@/auth/api-keys"
import { httpRateLimitedCounter } from "@/integrations/prometheus/metrics"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { RateLimitError } from "@/schema/errors/RateLimitError"
import { RequestHandler } from "express"
import type { IncomingHttpHeaders } from "http"

type Bucket = { tokens: number; updatedAt: number }

export class TokenBucketRateLimiter {
    private readonly buckets = new Map<string, Bucket>()
    private static readonly MAX_TRACKED_KEYS = 100_000

    constructor(
        readonly name: string,
        private readonly capacity: number,
        private readonly refillPerSecond: number,
        readonly enabled: boolean = !!process.env.PROD
    ) {}

    /** Takes one token for the key, or reports how long until one is available. */
    take(
        key: string,
        perMinute?: number
    ): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
        // A tier budget replaces the default refill rate; the burst stays the limiter's capacity.
        const refillPerSecond = perMinute !== undefined ? perMinute / 60 : this.refillPerSecond
        const now = Date.now()
        const bucket = this.buckets.get(key) ?? { tokens: this.capacity, updatedAt: now }

        const elapsedSeconds = (now - bucket.updatedAt) / 1000
        bucket.tokens = Math.min(this.capacity, bucket.tokens + elapsedSeconds * refillPerSecond)
        bucket.updatedAt = now

        if (bucket.tokens < 1) {
            this.buckets.set(key, bucket)
            return {
                allowed: false,
                retryAfterSeconds: Math.max(1, Math.ceil((1 - bucket.tokens) / refillPerSecond))
            }
        }

        bucket.tokens -= 1
        this.evictIfFull(now)
        this.buckets.set(key, bucket)
        return { allowed: true }
    }

    private evictIfFull(now: number) {
        if (this.buckets.size < TokenBucketRateLimiter.MAX_TRACKED_KEYS) return
        // A bucket idle for a full refill period is indistinguishable from a new one.
        const fullRefillMs = (this.capacity / this.refillPerSecond) * 1000
        for (const [key, bucket] of this.buckets) {
            if (now - bucket.updatedAt >= fullRefillMs) this.buckets.delete(key)
        }
        if (this.buckets.size >= TokenBucketRateLimiter.MAX_TRACKED_KEYS) this.buckets.clear()
    }
}

/** Cloudflare sets cf-connecting-ip; the socket address is the fallback for direct access. */
const clientKey = (headers: IncomingHttpHeaders, ip: string | undefined) =>
    headers["cf-connecting-ip"]?.toString() ?? ip ?? "unknown"

/** A consumer's keys share one budget, so extra keys cannot multiply a quota. */
const bucketKey = (client: ApiClient) =>
    client.consumerId ? `consumer:${client.consumerId}` : `key:${client.keyId}`

type Budget = "requestsPerMinute" | "heavyRequestsPerMinute"

/**
 * Without a budget the limiter is keyed on the caller's address. With one, a caller holding a tier
 * key is keyed on that key and refilled at the tier's per-minute rate; callers without tier
 * limits (file keys, no key) fall back to the address and the limiter's default rate, or are
 * skipped when skipWithoutTier is set.
 */
export const rateLimit = <P, S, B, Q>(
    limiter: TokenBucketRateLimiter,
    options: { budget?: Budget; skipWithoutTier?: boolean } = {}
): RequestHandler<P, S, B, Q> => {
    return (req, res, next) => {
        if (!limiter.enabled) return next()

        const tierBudget = options.budget && req.apiClient?.limits?.[options.budget]
        if (options.skipWithoutTier && tierBudget === undefined) return next()

        const result = tierBudget
            ? limiter.take(bucketKey(req.apiClient!), tierBudget)
            : limiter.take(clientKey(req.headers, req.ip))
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

/** Every request, per client. 600 requests a minute sustained with a burst of 120. */
export const globalLimiter = new TokenBucketRateLimiter("global", 120, 10)

/** Routes that run unbounded-history SQL (teammates, instances, history, clan stats). */
/** Every authenticated request on a tier key, at the tier's rate. */
export const clientLimiter = new TokenBucketRateLimiter("client", 120, 10)

export const heavyLimiter = new TokenBucketRateLimiter("heavy", 20, 0.5)
