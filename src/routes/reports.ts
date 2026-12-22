import { RaidHubRoute } from "@/core/RaidHubRoute"
import { zSiteReport } from "@/schema/components/SiteReport"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { zInsufficientPermissionsError } from "@/schema/errors/InsufficientPermissionsError"
import { zReportLimitError } from "@/schema/errors/ReportLimitError"
import { MAX_REPORTS_PER_REPORTER_PER_INSTANCE, ReportsService } from "@/services/site/reports"
import { SiteActor } from "@/services/site/site-actor"
import { z } from "zod"

const reports = new ReportsService()

export const createReportRoute = new RaidHubRoute({
    method: "post",
    description: `Report a PGCR for review. Each signed-in user may file ${MAX_REPORTS_PER_REPORTER_PER_INSTANCE} reports per instance. Requires a user token.`,
    body: z.object({
        instanceId: z
            .string()
            .regex(/^\d{9,12}$/)
            .transform(BigInt),
        categories: z.array(z.string().min(1).max(40)).min(1).max(10),
        heuristics: z.array(z.string().min(1).max(40)).max(10),
        explanation: z.string().trim().min(1).max(500),
        suspectedPlayers: z.array(z.string().min(1).max(64)).min(1).max(7),
        selfParticipation: z.boolean()
    }),
    response: {
        success: { statusCode: 201, schema: zSiteReport },
        errors: [
            {
                statusCode: 403,
                code: ErrorCode.InsufficientPermissionsError,
                schema: zInsufficientPermissionsError.shape.error
            },
            {
                statusCode: 409,
                code: ErrorCode.ReportLimitError,
                schema: zReportLimitError.shape.error
            }
        ] as const
    },
    async handler(req) {
        const reporter = SiteActor.fromAuth(req.auth)
        if (!reporter) {
            return RaidHubRoute.fail(ErrorCode.InsufficientPermissionsError, {
                message: "Forbidden" as const
            })
        }
        const result = await reports.submit(reporter, {
            instanceId: req.body.instanceId,
            categories: req.body.categories,
            heuristics: req.body.heuristics,
            players: req.body.suspectedPlayers,
            explanation: req.body.explanation,
            isReporterInInstance: req.body.selfParticipation
        })
        return result.outcome === "created"
            ? RaidHubRoute.ok(result.report)
            : RaidHubRoute.fail(ErrorCode.ReportLimitError, {
                  instanceId: req.body.instanceId,
                  limit: MAX_REPORTS_PER_REPORTER_PER_INSTANCE
              })
    }
})
