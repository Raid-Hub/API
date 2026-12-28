import { RaidHubRoute } from "@/core/RaidHubRoute"
import { zBotAccount } from "@/schema/components/BotAccount"
import { listBotAccounts } from "@/services/bots/accounts"
import { z } from "zod"

export const listBotAccountsRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "get",
    description: "List every account in the bot registry. Requires authentication.",
    response: {
        success: { statusCode: 200, schema: z.object({ accounts: z.array(zBotAccount) }) },
        errors: []
    },
    async handler() {
        return RaidHubRoute.ok({ accounts: await listBotAccounts() })
    }
})
