import { zInt64, zISO8601DateString } from "@/schema/output"
import { registry } from "@/schema/registry"
import { z } from "zod"
import { zSiteAccountRef } from "./SiteProfile"

export const zSiteReportStatus = registry.register(
    "SiteReportStatus",
    z.enum(["PENDING", "ACCEPTED", "REJECTED"])
)

export const zSiteReport = registry.register(
    "SiteReport",
    z.object({
        reportId: zInt64(),
        instanceId: zInt64(),
        status: zSiteReportStatus,
        categories: z.array(z.string()),
        heuristics: z.array(z.string()),
        players: z.array(z.string()),
        explanation: z.string(),
        isReporterInInstance: z.boolean(),
        reporter: z.object({
            bungieMembershipId: zInt64(),
            primaryAccount: zSiteAccountRef.nullable()
        }),
        closedByBungieMembershipId: zInt64().nullable().openapi({
            description: "Null while pending, and for closures made with a client token."
        }),
        createdAt: zISO8601DateString(),
        closedAt: zISO8601DateString({ nullable: true })
    })
)
