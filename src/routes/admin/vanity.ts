import { RaidHubRoute } from "@/core/RaidHubRoute"
import { zSiteProfile } from "@/schema/components/SiteProfile"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { zVanityNotFoundError } from "@/schema/errors/VanityNotFoundError"
import { zVanityTakenError } from "@/schema/errors/VanityTakenError"
import { zBigIntString, zCoercedNaturalNumber, zPage } from "@/schema/input"
import { zInt64 } from "@/schema/output"
import { ProfileDirectoryService } from "@/services/site/profile-directory"
import { z } from "zod"

const directory = new ProfileDirectoryService()

const zVanity = z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9][a-z0-9_-]{1,31}$/, "2 to 32 characters: letters, digits, hyphen, underscore")

export const listVanitiesRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "get",
    description: "List every Destiny account that holds a vanity, ordered by vanity.",
    query: z.object({
        page: zPage(),
        limit: zCoercedNaturalNumber().max(500).default(100)
    }),
    response: {
        success: { statusCode: 200, schema: z.object({ profiles: z.array(zSiteProfile) }) }
    },
    async handler(req) {
        return RaidHubRoute.ok({
            profiles: await directory.listWithVanity(req.query.page, req.query.limit)
        })
    }
})

export const setVanityRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "put",
    description:
        "Assign a vanity URL name to a Destiny account, replacing any vanity it already holds. The player must be one RaidHub has on record.",
    audit: { action: "vanity.set" },
    params: z.object({ destinyMembershipId: zBigIntString() }),
    body: z.object({ vanity: zVanity }),
    response: {
        success: { statusCode: 200, schema: zSiteProfile },
        errors: [
            {
                statusCode: 404,
                code: ErrorCode.PlayerNotFoundError,
                schema: z.object({ membershipId: zInt64() })
            },
            {
                statusCode: 409,
                code: ErrorCode.VanityTakenError,
                schema: zVanityTakenError.shape.error
            }
        ] as const
    },
    async handler(req) {
        const result = await directory.setVanity(req.params.destinyMembershipId, req.body.vanity)
        switch (result.outcome) {
            case "set":
                return RaidHubRoute.ok(result.profile)
            case "taken":
                return RaidHubRoute.fail(ErrorCode.VanityTakenError, { vanity: req.body.vanity })
            case "player_not_found":
                return RaidHubRoute.fail(ErrorCode.PlayerNotFoundError, {
                    membershipId: req.params.destinyMembershipId
                })
        }
    }
})

export const deleteVanityRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "delete",
    description: "Remove a vanity URL name, leaving the account without one.",
    audit: { action: "vanity.delete" },
    params: z.object({ vanity: z.string().trim().toLowerCase().min(1).max(64) }),
    response: {
        success: { statusCode: 200, schema: zSiteProfile },
        errors: [
            {
                statusCode: 404,
                code: ErrorCode.VanityNotFoundError,
                schema: zVanityNotFoundError.shape.error
            }
        ] as const
    },
    async handler(req) {
        const cleared = await directory.clearVanity(req.params.vanity)
        return cleared
            ? RaidHubRoute.ok(cleared)
            : RaidHubRoute.fail(ErrorCode.VanityNotFoundError, { vanity: req.params.vanity })
    }
})
