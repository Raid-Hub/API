import { z } from "zod"

export const DISCORD_CONTEXT_HEADER = "x-raidhub-discord-context"

export const zDiscordInvocationContext = z.object({
    interactionId: z.string(),
    commandName: z.string(),
    userId: z.string(),
    guildId: z.string().optional(),
    channelId: z.string().optional(),
    routeId: z.string()
})

export type DiscordInvocationContext = z.infer<typeof zDiscordInvocationContext>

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
