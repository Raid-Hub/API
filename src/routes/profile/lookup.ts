import { RaidHubRoute } from "@/core/RaidHubRoute"
import { zSiteProfile } from "@/schema/components/SiteProfile"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { zProfileNotFoundError } from "@/schema/errors/ProfileNotFoundError"
import { zVanityNotFoundError } from "@/schema/errors/VanityNotFoundError"
import { zBigIntString } from "@/schema/input"
import { ProfileDirectoryService } from "@/services/site/profile-directory"
import { z } from "zod"

const directory = new ProfileDirectoryService()

export const profileByVanityRoute = new RaidHubRoute({
    method: "get",
    description:
        "Look up a profile by its vanity URL name. Returns the Destiny account that holds the vanity and the person's primary account.",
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
        const profile = await directory.byVanity(req.params.vanity)
        return profile
            ? RaidHubRoute.ok(profile)
            : RaidHubRoute.fail(ErrorCode.VanityNotFoundError, { vanity: req.params.vanity })
    }
})

export const profileByDestinyIdRoute = new RaidHubRoute({
    method: "get",
    description:
        "Look up a profile by Destiny membership id. Returns the account's vanity, if any, and the person's primary account. A 404 means RaidHub holds no profile record for the account, not that the player does not exist.",
    params: z.object({ destinyMembershipId: zBigIntString() }),
    response: {
        success: { statusCode: 200, schema: zSiteProfile },
        errors: [
            {
                statusCode: 404,
                code: ErrorCode.ProfileNotFoundError,
                schema: zProfileNotFoundError.shape.error
            }
        ] as const
    },
    async handler(req) {
        const profile = await directory.byDestinyId(req.params.destinyMembershipId)
        return profile
            ? RaidHubRoute.ok(profile)
            : RaidHubRoute.fail(ErrorCode.ProfileNotFoundError, {
                  destinyMembershipId: req.params.destinyMembershipId
              })
    }
})
