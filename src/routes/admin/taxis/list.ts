import { RaidHubRoute } from "@/core/RaidHubRoute"
import { zTaxiAccount } from "@/schema/components/TaxiAccount"
import { listTaxiAccounts } from "@/services/taxis/accounts"
import { z } from "zod"

export const listTaxiAccountsRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "get",
    description:
        "List every account on the taxi list. Numbers cover the last 30 days. Requires authentication.",
    response: {
        success: { statusCode: 200, schema: z.object({ accounts: z.array(zTaxiAccount) }) },
        errors: []
    },
    async handler() {
        return RaidHubRoute.ok({ accounts: await listTaxiAccounts() })
    }
})
