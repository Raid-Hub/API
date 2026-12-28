import { RaidHubRoute } from "@/core/RaidHubRoute"
import { zTaxiAccount } from "@/schema/components/TaxiAccount"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { zBigIntString } from "@/schema/input"
import { zInt64 } from "@/schema/output"
import { decideTaxiAccount, getTaxiAccount } from "@/services/taxis/accounts"
import { z } from "zod"

const playerNotFound = {
    statusCode: 404,
    code: ErrorCode.PlayerNotFoundError,
    schema: z.object({
        membershipId: zInt64()
    })
} as const

export const getTaxiAccountRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "get",
    description:
        "Get one account's taxi list status and its numbers from the last 30 days, whether or not it is registered. Requires authentication.",
    params: z.object({
        membershipId: zBigIntString()
    }),
    response: {
        success: { statusCode: 200, schema: zTaxiAccount },
        errors: [playerNotFound]
    },
    async handler(req) {
        const membershipId = req.params.membershipId
        const account = await getTaxiAccount(membershipId)

        return account
            ? RaidHubRoute.ok(account)
            : RaidHubRoute.fail(ErrorCode.PlayerNotFoundError, { membershipId })
    }
})

export const putTaxiAccountRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "put",
    description:
        "Approve an account as a taxi, or reject it, which also removes an approved one. Past runs are recounted within 20 minutes. Requires authentication.",
    audit: {
        action: "taxis.account.decide"
    },
    params: z.object({
        membershipId: zBigIntString()
    }),
    body: z.object({
        status: z.enum(["approved", "rejected"])
    }),
    response: {
        success: { statusCode: 200, schema: zTaxiAccount },
        errors: [playerNotFound]
    },
    async handler(req) {
        const membershipId = req.params.membershipId
        const account = await getTaxiAccount(membershipId)

        if (!account) {
            return RaidHubRoute.fail(ErrorCode.PlayerNotFoundError, { membershipId })
        }

        const { runs, completions, medianSecondsPlayed, affectedRuns } = account
        await decideTaxiAccount({
            membershipId,
            status: req.body.status,
            decidedBy: req.auth?.bungieMembershipId ?? req.auth?.clientId ?? null,
            evidence: { runs, completions, medianSecondsPlayed, affectedRuns }
        })

        return RaidHubRoute.ok((await getTaxiAccount(membershipId))!)
    }
})
