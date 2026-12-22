import { adminProtected } from "@/auth/admin"
import { RaidHubRouter } from "@/core/RaidHubRouter"
import { awardBadgeRoute, createBadgeRoute, listBadgesRoute, revokeBadgeRoute } from "./badges"
import {
    closeInstancePgcrReportsRoute,
    closePgcrReportRoute,
    deletePgcrReportRoute,
    getPgcrReportRoute,
    listPgcrReportsRoute
} from "./pgcr-reports"
import { adminQueryRoute } from "./query"
import { reportingRouter } from "./reporting"
import { deleteVanityRoute, listVanitiesRoute, setVanityRoute } from "./vanity"

export const adminRouter = new RaidHubRouter({
    middlewares: [adminProtected],
    routes: [
        {
            path: "/query",
            route: adminQueryRoute
        },
        {
            path: "/reporting",
            route: reportingRouter
        },
        { path: "/pgcr-reports", route: listPgcrReportsRoute },
        {
            path: "/pgcr-reports/:reportId",
            route: [getPgcrReportRoute, deletePgcrReportRoute]
        },
        { path: "/pgcr-reports/:reportId/close", route: closePgcrReportRoute },
        {
            path: "/pgcr-reports/instance/:instanceId/close",
            route: closeInstancePgcrReportsRoute
        },
        { path: "/vanity", route: listVanitiesRoute },
        { path: "/vanity/:destinyMembershipId", route: setVanityRoute },
        { path: "/vanity/:vanity", route: deleteVanityRoute },
        { path: "/badges", route: [listBadgesRoute, createBadgeRoute] },
        {
            path: "/badges/:badgeId/holders/:destinyMembershipId",
            route: [awardBadgeRoute, revokeBadgeRoute]
        }
    ]
})
