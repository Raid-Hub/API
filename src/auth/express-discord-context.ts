import type { DiscordInvocationContext } from "@/integrations/discord/context-header"

declare global {
    namespace Express {
        interface Request {
            discord?: DiscordInvocationContext
        }
    }
}

export {}
