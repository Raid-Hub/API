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
    take(key: string): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
        const now = Date.now()
        const bucket = this.buckets.get(key) ?? { tokens: this.capacity, updatedAt: now }

        const elapsedSeconds = (now - bucket.updatedAt) / 1000
        bucket.tokens = Math.min(
            this.capacity,
            bucket.tokens + elapsedSeconds * this.refillPerSecond
        )
        bucket.updatedAt = now

        if (bucket.tokens < 1) {
            this.buckets.set(key, bucket)
            return {
                allowed: false,
                retryAfterSeconds: Math.max(
                    1,
                    Math.ceil((1 - bucket.tokens) / this.refillPerSecond)
                )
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

export const rateLimit = <P, S, B, Q>(
    limiter: TokenBucketRateLimiter
): RequestHandler<P, S, B, Q> => {
    return (req, res, next) => {
        if (!limiter.enabled) return next()

        const result = limiter.take(clientKey(req.headers, req.ip))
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
export const heavyLimiter = new TokenBucketRateLimiter("heavy", 20, 0.5)
