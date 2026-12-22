import { DISCORD_CONTEXT_HEADER, DiscordContextHeader } from "@/integrations/discord/context-header"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { InvalidDiscordAuthError } from "@/schema/errors/InvalidDiscordAuthError"
import { RequestHandler } from "express"

const invalidContext = (): InvalidDiscordAuthError => ({
    minted: new Date(),
    success: false,
    code: ErrorCode.InvalidDiscordAuthError,
    error: { message: "Invalid Discord context token" }
})

export const attachDiscordContext: RequestHandler = (req, res, next) => {
    const isBot = req.auth?.clientId !== undefined && req.auth.scopes.includes("bot:discord")
    const raw = req.headers[DISCORD_CONTEXT_HEADER]
    const stated = Array.isArray(raw) ? raw[0] : raw

    req.discord = undefined
    if (isBot && stated !== undefined) {
        try {
            req.discord = DiscordContextHeader.decode(stated)
        } catch {
            res.status(401).json(invalidContext())
            return
        }
    }
    next()
}
