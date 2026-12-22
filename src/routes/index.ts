import { RaidHubRouter } from "@/core/RaidHubRouter"
import { adminRouter } from "./admin"
import { clanBasicRoute } from "./clan/basic"
import { clanStatsRoute } from "./clanStats"
import { developerRouter } from "./developer"
import { instanceRoute } from "./instance"
import { leaderboardRouter } from "./leaderboard"
import { manifestRoute } from "./manifest"
import { metricsRouter } from "./metrics"
import { createMultiRoute, getMultiRoute, updateMultiRoute } from "./multi"
import { pgcrRoute } from "./pgcr"
import { playerRouter } from "./player"
import { profileRouter } from "./profile"
import { createReportRoute } from "./reports"
import { statusRoute } from "./status"
import { subscriptionsRouter } from "./subscriptions"

export const router = new RaidHubRouter({
    routes: [
        {
            path: "/manifest",
            route: manifestRoute
        },
        {
            path: "/status",
            route: statusRoute
        },
        {
            path: "/player",
            route: playerRouter
        },
        {
            path: "/profile",
            route: profileRouter
        },
        {
            path: "/instance/:instanceId",
            route: instanceRoute
        },
        {
            path: "/leaderboard",
            route: leaderboardRouter
        },
        {
            path: "/pgcr/:instanceId",
            route: pgcrRoute
        },
        {
            path: "/clan/:groupId",
            route: clanStatsRoute
        },
        {
            path: "/clan/:groupId/basic",
            route: clanBasicRoute
        },
        {
            path: "/metrics",
            route: metricsRouter
        },
        {
            path: "/developer",
            route: developerRouter
        },
        {
            path: "/admin",
            route: adminRouter
        },
        {
            path: "/reports",
            route: createReportRoute
        },
        {
            path: "/multi",
            route: createMultiRoute
        },
        {
            path: "/multi/:multiId",
            route: [getMultiRoute, updateMultiRoute]
        },
        {
            path: "/subscriptions",
            route: subscriptionsRouter
        }
    ]
})
