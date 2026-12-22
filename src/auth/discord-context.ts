import { DISCORD_CONTEXT_HEADER, DiscordContextHeader } from "@/integrations/discord/context-header"
import { verifyDiscordInvocationContext } from "@/integrations/discord/context-jwt"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { InvalidDiscordAuthError } from "@/schema/errors/InvalidDiscordAuthError"
import { RequestHandler } from "express"
import { IncomingHttpHeaders } from "http"

const DISCORD_AUTH_SCHEME = "Discord"

const authorizationHeaderValue = (headers: IncomingHttpHeaders): string | undefined => {
    const raw = headers.authorization
    if (raw === undefined) return undefined
    if (Array.isArray(raw)) return raw[0]
    return raw
}

const extractDiscordContextToken = (authorizationHeader?: string) => {
    if (!authorizationHeader) return null
    const [scheme, token] = authorizationHeader.trim().split(/\s+/, 2)
    if (scheme !== DISCORD_AUTH_SCHEME) return null
    return token || null
}

const invalidContext = (): InvalidDiscordAuthError => ({
    minted: new Date(),
    success: false,
    code: ErrorCode.InvalidDiscordAuthError,
    error: { message: "Invalid Discord context token" }
})

export const attachDiscordContext: RequestHandler = (req, res, next) => {
    const token = extractDiscordContextToken(authorizationHeaderValue(req.headers))
    if (!token) {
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
        return
    }

    try {
        req.discord = verifyDiscordInvocationContext(token)
        next()
    } catch {
        res.status(401).json(invalidContext())
    }
}
