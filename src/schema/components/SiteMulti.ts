import { zInt64, zISO8601DateString } from "@/schema/output"
import { registry } from "@/schema/registry"
import { z } from "zod"

export const zSiteMulti = registry.register(
    "SiteMulti",
    z.object({
        id: z.string(),
        name: z.string(),
        instanceIds: z.array(zInt64()),
        ownedByCaller: z.boolean().openapi({
            description: "Whether the caller's token belongs to the person who owns this multi."
        }),
        createdAt: zISO8601DateString(),
        updatedAt: zISO8601DateString()
    })
)
