import { zDestinyMembershipType } from "@/schema/enums/DestinyMembershipType"
import { zInt64 } from "@/schema/output"
import { registry } from "@/schema/registry"
import { z } from "zod"

export const zSiteAccountRef = registry.register(
    "SiteAccountRef",
    z.object({
        destinyMembershipId: zInt64(),
        destinyMembershipType: zDestinyMembershipType
    })
)

export const zSiteProfile = registry.register(
    "SiteProfile",
    z.object({
        destinyMembershipId: zInt64(),
        destinyMembershipType: zDestinyMembershipType,
        vanity: z.string().nullable().openapi({
            description: "The custom profile URL name assigned to this Destiny account, if any."
        }),
        primaryAccount: zSiteAccountRef.nullable().openapi({
            description:
                "The Destiny account that stands for this person on their profile page. Null when the person has no primary account on record."
        })
    })
)
