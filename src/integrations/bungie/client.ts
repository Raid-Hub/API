import { apiVersion } from "@/core/version"
import { BungieFetchConfig } from "bungie-net-core"
import { BungieNetResponse } from "bungie-net-core/interfaces"
import { BungieApiError } from "./error"

const BUNGIE_REQUEST_TIMEOUT_MS = 10_000

const htmlRegex = /<title>(.*?)<\/title>/

const inMemoryCache = new Map<
    string,
    {
        data: unknown
        timer: Timer
    }
>()

const inFlightRequests = new Map<string, Promise<unknown>>()

export const bungiePlatformHttp = (opts: { ttl: number }) => ({
    fetch: async <T>(config: BungieFetchConfig) => {
        const cacheKey = config.url.toString()

        // Check cache first
        if (inMemoryCache.has(cacheKey)) {
            return inMemoryCache.get(cacheKey)!.data as T
        }

        // Check if request is already in-flight
        if (inFlightRequests.has(cacheKey)) {
            return inFlightRequests.get(cacheKey)! as Promise<T>
        }

        // Create the request promise
        const requestPromise = (async () => {
            const apiKey = process.env.BUNGIE_API_KEY
            if (!apiKey) {
                throw new Error("Missing Bungie API Key")
            }

            const headers = new Headers(config.headers)
            headers.append("X-API-KEY", apiKey)
            headers.append("User-Agent", `RaidHub-API/${apiVersion} (contact=admin@raidhub.io)`)

            const response = await fetch(config.url, {
                method: config.method,
                headers: headers,
                body: config.body,
                signal: AbortSignal.timeout(BUNGIE_REQUEST_TIMEOUT_MS)
            })

            if (response.headers.get("content-type")?.includes("application/json")) {
                const data = (await response.json()) as BungieNetResponse<unknown>

                if (!("ErrorCode" in data)) {
                    throw new Error("Invalid JSON response", {
                        cause: data
                    })
                }

                if (data.ErrorCode !== 1) {
                    throw new BungieApiError({
                        cause: data,
                        url: config.url
                    })
                } else {
                    // This is needed because we could have fired multiple requests to the same URL simultaneously
                    if (inMemoryCache.has(cacheKey)) {
                        clearTimeout(inMemoryCache.get(cacheKey)!.timer)
                    }
                    inMemoryCache.set(cacheKey, {
                        data,
                        timer: setTimeout(() => {
                            inMemoryCache.delete(cacheKey)
                        }, opts.ttl)
                    })

                    return data as T
                }
            } else {
                const body = await response.text()
                const match = body.match(htmlRegex)
                if (match) {
                    throw new Error(`Invalid HTML response (${response.status}): ${match[1]}`, {
                        cause: body
                    })
                } else {
                    throw new Error(
                        `Invalid response (${response.status}): ${response.statusText}`,
                        {
                            cause: body
                        }
                    )
                }
            }
        })()

        // Track the in-flight request
        inFlightRequests.set(cacheKey, requestPromise)

        try {
            const result = await requestPromise
            return result
        } finally {
            // Clean up in-flight request tracker
            inFlightRequests.delete(cacheKey)
        }
    }
})
