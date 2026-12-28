import { RaidHubRoute } from "@/core/RaidHubRoute"
import { zBotAccount } from "@/schema/components/BotAccount"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { zBigIntString } from "@/schema/input"
import { zInt64 } from "@/schema/output"
import { decideBotAccount, getBotAccount } from "@/services/bots/accounts"
import { z } from "zod"

const playerNotFound = {
    statusCode: 404,
    code: ErrorCode.PlayerNotFoundError,
    schema: z.object({
        membershipId: zInt64()
    })
} as const

export const getBotAccountRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "get",
    description:
        "Get one account's bot registry status and the numbers to judge it by, whether or not it is registered. Requires authentication.",
    params: z.object({
        membershipId: zBigIntString()
    }),
    response: {
        success: { statusCode: 200, schema: zBotAccount },
        errors: [playerNotFound]
    },
    async handler(req) {
        const membershipId = req.params.membershipId
        const account = await getBotAccount(membershipId)

        return account
            ? RaidHubRoute.ok(account)
            : RaidHubRoute.fail(ErrorCode.PlayerNotFoundError, { membershipId })
    }
})

export const putBotAccountRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "put",
    description:
        "Approve an account as a bot, or reject it, which also removes an approved one. Past runs are recounted within 20 minutes. Requires authentication.",
    audit: {
        action: "bots.account.decide"
    },
    params: z.object({
        membershipId: zBigIntString()
    }),
    body: z.object({
        status: z.enum(["approved", "rejected"])
    }),
    response: {
        success: { statusCode: 200, schema: zBotAccount },
        errors: [playerNotFound]
    },
    async handler(req) {
        const membershipId = req.params.membershipId
        const account = await getBotAccount(membershipId)

        if (!account) {
            return RaidHubRoute.fail(ErrorCode.PlayerNotFoundError, { membershipId })
        }

        const { runs, completions, medianSecondsPlayed, affectedRuns } = account
        await decideBotAccount({
            membershipId,
            status: req.body.status,
            decidedBy: req.auth?.bungieMembershipId ?? req.auth?.clientId ?? null,
            evidence: { runs, completions, medianSecondsPlayed, affectedRuns }
        })

        return RaidHubRoute.ok((await getBotAccount(membershipId))!)
    }
})
