import { RaidHubRouter } from "@/core/RaidHubRouter"
import { adminRouter } from "./admin"
import { adminAuthorizationRoute } from "./authorize/admin"
import { userAuthorizationRoute } from "./authorize/user"
import { clanBasicRoute } from "./clan/basic"
import { clanSearchRoute } from "./clan/search"
import { clanStatsRoute } from "./clanStats"
import { developerRouter } from "./developer"
import { instanceRoute } from "./instance"
import { leaderboardRouter } from "./leaderboard"
import { manifestRoute } from "./manifest"
import { manifestSealsRoute } from "./manifestSeals"
import { metricsRouter } from "./metrics"
import { pgcrRoute } from "./pgcr"
import { playerRouter } from "./player"
import { statusRoute } from "./status"
import { subscriptionsRouter } from "./subscriptions"

export const router = new RaidHubRouter({
    routes: [
        {
            path: "/manifest",
            route: manifestRoute
        },
        {
            path: "/manifest/seals",
            route: manifestSealsRoute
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
            path: "/clan/search",
            route: clanSearchRoute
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
            path: "/authorize/admin",
            route: adminAuthorizationRoute
        },
        {
            path: "/authorize/user",
            route: userAuthorizationRoute
        },
        {
            path: "/subscriptions",
            route: subscriptionsRouter
        }
    ]
})
