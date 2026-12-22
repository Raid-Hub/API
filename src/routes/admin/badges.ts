import { RaidHubRoute } from "@/core/RaidHubRoute"
import { zSiteBadge, zSiteBadgeHolder } from "@/schema/components/SiteBadge"
import { zAccountNotLinkedError } from "@/schema/errors/AccountNotLinkedError"
import { zBadgeExistsError } from "@/schema/errors/BadgeExistsError"
import { zBadgeNotFoundError } from "@/schema/errors/BadgeNotFoundError"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { zProfileNotFoundError } from "@/schema/errors/ProfileNotFoundError"
import { zBigIntString } from "@/schema/input"
import { BadgesService, type BadgeChangeResult } from "@/services/site/badges"
import { z } from "zod"

const badges = new BadgesService()

const zBadgeId = z.string().min(1).max(64)

const holderParams = z.object({ badgeId: zBadgeId, destinyMembershipId: zBigIntString() })

const holderErrors = [
    {
        statusCode: 404,
        code: ErrorCode.BadgeNotFoundError,
        schema: zBadgeNotFoundError.shape.error
    },
    {
        statusCode: 404,
        code: ErrorCode.ProfileNotFoundError,
        schema: zProfileNotFoundError.shape.error
    },
    {
        statusCode: 409,
        code: ErrorCode.AccountNotLinkedError,
        schema: zAccountNotLinkedError.shape.error
    }
] as const

class BadgeHolderResponses {
    static from(
        result: BadgeChangeResult,
        params: { badgeId: string; destinyMembershipId: bigint }
    ) {
        switch (result.outcome) {
            case "changed":
                return RaidHubRoute.ok(result.holder)
            case "badge_not_found":
                return RaidHubRoute.fail(ErrorCode.BadgeNotFoundError, { badgeId: params.badgeId })
            case "profile_not_found":
                return RaidHubRoute.fail(ErrorCode.ProfileNotFoundError, {
                    destinyMembershipId: params.destinyMembershipId
                })
            case "not_linked":
                return RaidHubRoute.fail(ErrorCode.AccountNotLinkedError, {
                    destinyMembershipId: params.destinyMembershipId
                })
        }
    }
}

export const listBadgesRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "get",
    description: "List every badge that can be awarded.",
    response: {
        success: { statusCode: 200, schema: z.object({ badges: z.array(zSiteBadge) }) }
    },
    async handler() {
        return RaidHubRoute.ok({ badges: await badges.list() })
    }
})

export const createBadgeRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "post",
    description: "Create a badge. The icon is a file name under the website's badge icon folder.",
    audit: { action: "badges.create" },
    body: z.object({
        id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
        name: z.string().trim().min(1).max(100),
        description: z.string().trim().min(1).max(500),
        iconFileName: z.string().regex(/^[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/)
    }),
    response: {
        success: { statusCode: 201, schema: zSiteBadge },
        errors: [
            {
                statusCode: 409,
                code: ErrorCode.BadgeExistsError,
                schema: zBadgeExistsError.shape.error
            }
        ] as const
    },
    async handler(req) {
        const badge = {
            id: req.body.id,
            name: req.body.name,
            description: req.body.description,
            icon: `/icons/badges/${req.body.iconFileName}`
        }
        return (await badges.create(badge))
            ? RaidHubRoute.ok(badge)
            : RaidHubRoute.fail(ErrorCode.BadgeExistsError, { badgeId: badge.id })
    }
})

export const awardBadgeRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "put",
    description:
        "Award a badge to the person behind a Destiny account. Awarding a badge they already hold succeeds without change.",
    audit: { action: "badges.award" },
    params: holderParams,
    response: {
        success: { statusCode: 200, schema: zSiteBadgeHolder },
        errors: holderErrors
    },
    async handler(req) {
        return BadgeHolderResponses.from(
            await badges.award(req.params.badgeId, req.params.destinyMembershipId),
            req.params
        )
    }
})

export const revokeBadgeRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "delete",
    description:
        "Take a badge from the person behind a Destiny account. Revoking a badge they do not hold succeeds without change.",
    audit: { action: "badges.revoke" },
    params: holderParams,
    response: {
        success: { statusCode: 200, schema: zSiteBadgeHolder },
        errors: holderErrors
    },
    async handler(req) {
        return BadgeHolderResponses.from(
            await badges.revoke(req.params.badgeId, req.params.destinyMembershipId),
            req.params
        )
    }
})
