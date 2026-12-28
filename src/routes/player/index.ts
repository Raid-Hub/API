import { RaidHubRouter } from "@/core/RaidHubRouter"
import { playerBasicBatchRoute } from "./basic-batch"
import { playerBasicRoute } from "./membershipId/basic"
import { playerHistoryRoute } from "./membershipId/history"
import { playerInstancesRoute } from "./membershipId/instances"
import { playerProfileRoute } from "./membershipId/profile"
import { playerSharedInstancesRoute } from "./membershipId/shared-instances"
import { playerTeammatesRoute } from "./membershipId/teammates"
import { playerSearchRoute } from "./search"

export const playerRouter = new RaidHubRouter({
    routes: [
        { path: "/search", route: playerSearchRoute },
        { path: "/basic/batch", route: playerBasicBatchRoute },
        {
            path: "/:membershipId",
            route: new RaidHubRouter({
                routes: [
                    {
                        path: "/history",
                        route: playerHistoryRoute
                    },
                    {
                        path: "/basic",
                        route: playerBasicRoute
                    },
                    {
                        path: "/profile",
                        route: playerProfileRoute
                    },
                    {
                        path: "/teammates",
                        route: playerTeammatesRoute
                    },
                    {
                        path: "/instances",
                        route: playerInstancesRoute
                    },
                    {
                        path: "/shared-instances",
                        route: playerSharedInstancesRoute
                    }
                ]
            })
        }
    ]
})
