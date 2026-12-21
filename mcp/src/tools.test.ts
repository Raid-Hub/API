import { describe, expect, test } from "bun:test"
import { RaidHubClient } from "./client"
import { RaidHubTools } from "./tools"

const clientFor = (respond: (url: URL, headers: Headers) => Response) =>
    new RaidHubClient("key-123", "https://api.test", (async (input: URL, init?: RequestInit) =>
        respond(input, new Headers(init?.headers))) as unknown as typeof fetch)

const ok = (response: unknown) =>
    new Response(JSON.stringify({ success: true, response }), {
        headers: { "content-type": "application/json" }
    })

describe("RaidHubTools.call", () => {
    test("sends the caller's key and query and returns the API response as text", async () => {
        let seen: { url: URL; key: string | null } | null = null
        const client = clientFor((url, headers) => {
            seen = { url, key: headers.get("x-api-key") }
            return ok({ results: [{ membershipId: "1" }] })
        })

        const result = await new RaidHubTools(client).call(() =>
            client.get("/player/search", { query: "abc", count: 5 })
        )

        expect(seen!.key).toBe("key-123")
        expect(seen!.url.toString()).toBe("https://api.test/player/search?query=abc&count=5")
        expect(result.content[0].text).toBe('{"results":[{"membershipId":"1"}]}')
    })

    test("a 429 becomes a tool error that tells the agent when to retry", async () => {
        const client = clientFor(
            () =>
                new Response(
                    JSON.stringify({
                        success: false,
                        code: "RateLimitError",
                        error: { message: "Too many requests", retryAfterSeconds: 7 }
                    }),
                    { status: 429 }
                )
        )

        const result = await new RaidHubTools(client).call(() => client.get("/status"))

        expect(result).toMatchObject({ isError: true })
        expect(result.content[0].text).toBe(
            "RateLimitError (429): Too many requests. Retry after 7s"
        )
    })

    test("oversized responses are truncated so one call cannot flood the context", async () => {
        const client = clientFor(() => ok({ blob: "x".repeat(50_000) }))

        const result = await new RaidHubTools(client).call(() => client.get("/status"))

        expect(result.content[0].text.length).toBeLessThan(20_100)
        expect(result.content[0].text.endsWith("[truncated]")).toBe(true)
    })
})
