import { zDiscordInvocationContext, type DiscordInvocationContext } from "./context-jwt"

export const DISCORD_CONTEXT_HEADER = "x-raidhub-discord-context"

/**
 * The invocation context a bot states alongside its own bearer token, as base64url JSON. It
 * carries no signature of its own: it is only read for a caller already proven to be the bot.
 */
export class DiscordContextHeader {
    static encode(context: DiscordInvocationContext): string {
        return Buffer.from(JSON.stringify(context)).toString("base64url")
    }

    /** Throws when the value is not a well-formed invocation context. */
    static decode(value: string): DiscordInvocationContext {
        return zDiscordInvocationContext.parse(
            JSON.parse(Buffer.from(value, "base64url").toString("utf8"))
        )
    }
}
