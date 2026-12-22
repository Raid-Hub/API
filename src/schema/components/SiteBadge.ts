import { zInt64 } from "@/schema/output"
import { registry } from "@/schema/registry"
import { z } from "zod"

export const zSiteBadge = registry.register(
    "SiteBadge",
    z.object({
        id: z.string(),
        name: z.string(),
        description: z.string(),
        icon: z.string().openapi({ description: "Path of the badge image on the website." })
    })
)

export const zSiteBadgeHolder = registry.register(
    "SiteBadgeHolder",
    z.object({
        destinyMembershipId: zInt64(),
        vanity: z.string().nullable(),
        badges: z.array(zSiteBadge)
    })
)
