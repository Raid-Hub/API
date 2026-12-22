import { DISCORD_CONTEXT_HEADER, DiscordContextHeader } from "@/integrations/discord/context-header"
import { describe, expect, test } from "bun:test"
import type { AuthContext } from "./auth-context"
import { attachDiscordContext } from "./discord-context"

describe("attachDiscordContext", () => {
    test("ignores non-Discord authorization headers provided as arrays", () => {
        let nextCalled = false
        const req = {
            headers: {
                authorization: ["Bearer token"]
            }
        } as unknown as Parameters<typeof attachDiscordContext>[0]
        const res = {} as Parameters<typeof attachDiscordContext>[1]

        attachDiscordContext(req, res, () => {
            nextCalled = true
        })

        expect(nextCalled).toBe(true)
        expect((req as { discord?: unknown }).discord).toBeUndefined()
    })

    test("returns InvalidDiscordAuthError for invalid Discord token in header array", () => {
        let statusCode: number | undefined
        let payload: unknown
        const req = {
            headers: {
                authorization: ["Discord invalid-token"]
            }
        } as unknown as Parameters<typeof attachDiscordContext>[0]
        const res = {
            status: (code: number) => {
                statusCode = code
                return {
                    json: (body: unknown) => {
                        payload = body
                    }
                }
            }
        } as Parameters<typeof attachDiscordContext>[1]

        attachDiscordContext(req, res, () => {})

        expect(statusCode).toBe(401)
        expect(payload).toMatchObject({
            success: false,
            code: "InvalidDiscordAuthError",
            error: {
                message: "Invalid Discord context token"
            }
        })
    })
})

describe("attachDiscordContext with the context header", () => {
    const context = {
        interactionId: "1",
        commandName: "subscribe",
        userId: "2",
        guildId: "3",
        channelId: "4",
        routeId: "r"
    }

    const botAuth: AuthContext = {
        isAdmin: false,
        bungieMembershipIds: [],
        destinyMembershipIds: [],
        clientId: "client_bot",
        scopes: ["bot:discord"]
    }

    const run = (auth: AuthContext | undefined, header: string | string[]) => {
        let status: number | undefined
        let nextCalled = false
        const req = {
            auth,
            headers: { [DISCORD_CONTEXT_HEADER]: header }
        } as unknown as Parameters<typeof attachDiscordContext>[0]
        const res = {
            status: (code: number) => {
                status = code
                return { json: () => {} }
            }
        } as unknown as Parameters<typeof attachDiscordContext>[1]
        attachDiscordContext(req, res, () => {
            nextCalled = true
        })
        return { req, status, nextCalled }
    }

    test("the bot's stated guild and channel reach the route", () => {
        const { req, nextCalled } = run(botAuth, DiscordContextHeader.encode(context))

        expect(nextCalled).toBe(true)
        expect(req.discord).toMatchObject({ guildId: "3", channelId: "4" })
    })

    test("a caller that is not the bot cannot choose a guild by sending the header", () => {
        const person: AuthContext = {
            ...botAuth,
            clientId: undefined,
            profileId: "prf_a",
            scopes: ["public:read"]
        }
        const { req, nextCalled } = run(person, DiscordContextHeader.encode(context))

        expect(nextCalled).toBe(true)
        expect(req.discord).toBeUndefined()
    })

    test("a client without the bot scope cannot choose a guild either", () => {
        const { req } = run(
            { ...botAuth, scopes: ["admin:*"] },
            DiscordContextHeader.encode(context)
        )
        expect(req.discord).toBeUndefined()
    })

    test("a malformed header from the bot is refused instead of ignored", () => {
        for (const bad of [
            "not base64 json",
            DiscordContextHeader.encode({ ...context, guildId: 3 } as never)
        ]) {
            const { status, nextCalled } = run(botAuth, bad)
            expect(status).toBe(401)
            expect(nextCalled).toBe(false)
        }
    })

    test("the header is ignored when no bearer token was presented", () => {
        const { req, status } = run(undefined, "ignored")
        expect(status).toBeUndefined()
        expect(req.discord).toBeUndefined()
    })
})
