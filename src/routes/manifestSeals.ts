import { RaidHubRoute } from "@/core/RaidHubRoute"
import { cacheControl } from "@/middleware/cache-control"
import { zRaidSeal } from "@/schema/components/SealCatalog"
import { listSeals } from "@/services/manifest/seals"
import { z } from "zod"

export const manifestSealsRoute = new RaidHubRoute({
    method: "get",
    description: `Raid and Pantheon seals and the Bungie record hashes of their triumphs.`,
    middleware: [cacheControl(300)],
    response: {
        success: {
            statusCode: 200,
            schema: z
                .object({
                    seals: z.array(zRaidSeal).openapi({ description: "Newest activity first" })
                })
                .strict()
        }
    },
    handler: async () => RaidHubRoute.ok({ seals: await listSeals() })
})
