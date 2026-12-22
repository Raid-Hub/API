import { RaidHubRoute } from "@/core/RaidHubRoute"
import { zSiteBadge } from "@/schema/components/SiteBadge"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { zProfileNotFoundError } from "@/schema/errors/ProfileNotFoundError"
import { zBigIntString } from "@/schema/input"
import { BadgesService } from "@/services/site/badges"
import { z } from "zod"

const badges = new BadgesService()

export const profileBadgesRoute = new RaidHubRoute({
    method: "get",
    description:
        "The badges shown on a profile. Badges belong to the person, so every Destiny account they linked shows the same set.",
    params: z.object({ destinyMembershipId: zBigIntString() }),
    response: {
        success: { statusCode: 200, schema: z.object({ badges: z.array(zSiteBadge) }) },
        errors: [
            {
                statusCode: 404,
                code: ErrorCode.ProfileNotFoundError,
                schema: zProfileNotFoundError.shape.error
            }
        ] as const
    },
    async handler(req) {
        const holder = await badges.heldByAccount(req.params.destinyMembershipId)
        return holder
            ? RaidHubRoute.ok({ badges: holder.badges })
            : RaidHubRoute.fail(ErrorCode.ProfileNotFoundError, {
                  destinyMembershipId: req.params.destinyMembershipId
              })
    }
})
