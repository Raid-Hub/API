import { canAccessProtectedResource } from "@/auth/protected-resource"
import { RaidHubRoute } from "@/core/RaidHubRoute"
import { heavyLimiter, rateLimit } from "@/middleware/rate-limit"
import { zSharedInstance } from "@/schema/components/SharedInstance"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { zBigIntString, zSplitCommaSeparatedString } from "@/schema/input"
import { zInt64 } from "@/schema/output"
import { getPlayer } from "@/services/player"
import { getSharedInstances } from "@/services/player-instances/shared"
import { z } from "zod"

/** Far above any real pair, so it bounds the response without cutting totals short in practice. */
const MAX_SHARED_INSTANCES = 10_000

export const playerSharedInstancesRoute = new RaidHubRoute({
    method: "get",
    description:
        "Every instance the player shares with another player, newest first. Requires authentication as the player.",
    isProtectedPlayerRoute: true,
    params: z.object({
        membershipId: zBigIntString()
    }),
    query: z.object({
        membershipIds: zSplitCommaSeparatedString(zBigIntString(), a => a.min(1).max(6)).openapi({
            description:
                "The accounts of the other player. An instance counts if any one of them is in it."
        }),
        linkedMembershipIds: zSplitCommaSeparatedString(zBigIntString(), a =>
            a.max(5).default([])
        ).openapi({
            description:
                "The player's other accounts, so history under any of them counts. Each needs the same access as the path."
        })
    }),
    response: {
        success: {
            statusCode: 200,
            schema: z.object({
                instances: z.array(zSharedInstance),
                truncated: z.boolean().openapi({
                    description: `Whether older instances were left out, past ${MAX_SHARED_INSTANCES}`
                })
            })
        },
        errors: [
            {
                statusCode: 404,
                code: ErrorCode.PlayerNotFoundError,
                schema: z.object({
                    membershipId: zInt64()
                })
            },
            {
                statusCode: 403,
                code: ErrorCode.PlayerProtectedResourceError,
                schema: z.object({
                    message: z.string(),
                    membershipId: zInt64()
                })
            }
        ]
    },
    middleware: [rateLimit(heavyLimiter, "heavyRequestsPerMinute")],
    async handler(req) {
        const { membershipId } = req.params
        const ownMembershipIds = [membershipId, ...req.query.linkedMembershipIds]

        if (!(await getPlayer(membershipId))) {
            return RaidHubRoute.fail(ErrorCode.PlayerNotFoundError, { membershipId })
        }

        for (const id of ownMembershipIds) {
            if (!(await canAccessProtectedResource(id, req.auth))) {
                return RaidHubRoute.fail(ErrorCode.PlayerProtectedResourceError, {
                    message: "You do not have permission to query on this player's instances",
                    membershipId: id
                })
            }
        }

        const instances = await getSharedInstances(ownMembershipIds, req.query.membershipIds, {
            count: MAX_SHARED_INSTANCES + 1
        })

        return RaidHubRoute.ok({
            instances: instances.slice(0, MAX_SHARED_INSTANCES),
            truncated: instances.length > MAX_SHARED_INSTANCES
        })
    }
})
