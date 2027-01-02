import { RaidHubRoute } from "@/core/RaidHubRoute"
import { cacheControl } from "@/middleware/cache-control"
import { zRaidSeal, zSealTriumph } from "@/schema/components/SealCatalog"
import { zNumericalRecordKey } from "@/schema/output"
import { SEAL_LANGUAGES, getSealCatalog } from "@/services/manifest/seals"
import { z } from "zod"

export const manifestSealsRoute = new RaidHubRoute({
    method: "get",
    description: `Raid and Pantheon seals with the triumphs of each, copied from the Bungie manifest.`,
    middleware: [cacheControl(300)],
    query: z.object({
        language: z.enum(SEAL_LANGUAGES).default("en")
    }),
    response: {
        success: {
            statusCode: 200,
            schema: z
                .object({
                    seals: z.array(zRaidSeal).openapi({ description: "Newest activity first" }),
                    triumphs: z
                        .record(zNumericalRecordKey("uint32"), zSealTriumph)
                        .openapi({ description: "Every triumph the seals name, by record hash" })
                })
                .strict()
        }
    },
    handler: async req => RaidHubRoute.ok(await getSealCatalog(req.query.language))
})
