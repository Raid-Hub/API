import { RaidHubRoute } from "@/core/RaidHubRoute"
import { zSiteReport, zSiteReportStatus } from "@/schema/components/SiteReport"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { zNoPendingReportsError } from "@/schema/errors/NoPendingReportsError"
import { zReportClosedError } from "@/schema/errors/ReportClosedError"
import { zReportNotFoundError } from "@/schema/errors/ReportNotFoundError"
import { zBigIntString, zCoercedNaturalNumber, zPage } from "@/schema/input"
import { ReportsService } from "@/services/site/reports"
import { SiteActor } from "@/services/site/site-actor"
import { z } from "zod"

const reports = new ReportsService()

const zClosedStatus = z.enum(["ACCEPTED", "REJECTED"])

const reportNotFound = {
    statusCode: 404,
    code: ErrorCode.ReportNotFoundError,
    schema: zReportNotFoundError.shape.error
} as const

export const listPgcrReportsRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "get",
    description:
        "List PGCR reports for review. Text search matches the instance id, suspected players, heuristics, categories and explanation.",
    query: z.object({
        page: zPage(),
        limit: zCoercedNaturalNumber().max(500).default(100),
        sort: z.enum(["createdAt", "closedAt"]).default("createdAt"),
        sortOrder: z.enum(["asc", "desc"]).default("desc"),
        status: zSiteReportStatus.optional(),
        search: z.string().trim().min(1).max(200).optional()
    }),
    response: {
        success: { statusCode: 200, schema: z.object({ reports: z.array(zSiteReport) }) }
    },
    async handler(req) {
        const { page, limit, sort, sortOrder, status, search } = req.query
        return RaidHubRoute.ok({
            reports: await reports.search({
                offset: (page - 1) * limit,
                limit,
                sort,
                sortOrder,
                status,
                text: search
            })
        })
    }
})

export const getPgcrReportRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "get",
    description: "Get one PGCR report.",
    params: z.object({ reportId: zBigIntString() }),
    response: {
        success: { statusCode: 200, schema: zSiteReport },
        errors: [reportNotFound] as const
    },
    async handler(req) {
        const report = await reports.get(req.params.reportId)
        return report
            ? RaidHubRoute.ok(report)
            : RaidHubRoute.fail(ErrorCode.ReportNotFoundError, { reportId: req.params.reportId })
    }
})

export const closePgcrReportRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "post",
    description: "Close a pending PGCR report as accepted or rejected.",
    audit: { action: "pgcr-reports.close" },
    params: z.object({ reportId: zBigIntString() }),
    body: z.object({ status: zClosedStatus }),
    response: {
        success: { statusCode: 200, schema: zSiteReport },
        errors: [
            reportNotFound,
            {
                statusCode: 409,
                code: ErrorCode.ReportClosedError,
                schema: zReportClosedError.shape.error
            }
        ] as const
    },
    async handler(req) {
        const result = await reports.close(
            req.params.reportId,
            req.body.status,
            SiteActor.fromAuth(req.auth)
        )
        switch (result.outcome) {
            case "closed":
                return RaidHubRoute.ok(result.report)
            case "not_found":
                return RaidHubRoute.fail(ErrorCode.ReportNotFoundError, {
                    reportId: req.params.reportId
                })
            case "already_closed":
                return RaidHubRoute.fail(ErrorCode.ReportClosedError, {
                    reportId: req.params.reportId
                })
        }
    }
})

export const closeInstancePgcrReportsRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "post",
    description: "Close every pending report on an instance as accepted or rejected.",
    audit: { action: "pgcr-reports.close-instance" },
    params: z.object({ instanceId: zBigIntString() }),
    body: z.object({ status: zClosedStatus }),
    response: {
        success: { statusCode: 200, schema: z.object({ reports: z.array(zSiteReport) }) },
        errors: [
            {
                statusCode: 404,
                code: ErrorCode.NoPendingReportsError,
                schema: zNoPendingReportsError.shape.error
            }
        ] as const
    },
    async handler(req) {
        const closed = await reports.closePendingForInstance(
            req.params.instanceId,
            req.body.status,
            SiteActor.fromAuth(req.auth)
        )
        return closed.length > 0
            ? RaidHubRoute.ok({ reports: closed })
            : RaidHubRoute.fail(ErrorCode.NoPendingReportsError, {
                  instanceId: req.params.instanceId
              })
    }
})

export const deletePgcrReportRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    method: "delete",
    description: "Delete a PGCR report.",
    audit: { action: "pgcr-reports.delete" },
    params: z.object({ reportId: zBigIntString() }),
    response: {
        success: { statusCode: 200, schema: z.object({ deleted: z.literal(true) }) },
        errors: [reportNotFound] as const
    },
    async handler(req) {
        return (await reports.delete(req.params.reportId))
            ? RaidHubRoute.ok({ deleted: true as const })
            : RaidHubRoute.fail(ErrorCode.ReportNotFoundError, { reportId: req.params.reportId })
    }
})
