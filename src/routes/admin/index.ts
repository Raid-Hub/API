import { adminProtected } from "@/auth/admin"
import { RaidHubRouter } from "@/core/RaidHubRouter"
import { botsRouter } from "./bots"
import { adminQueryRoute } from "./query"
import { reportingRouter } from "./reporting"

export const adminRouter = new RaidHubRouter({
    middlewares: [adminProtected],
    routes: [
        {
            path: "/query",
            route: adminQueryRoute
        },
        {
            path: "/bots",
            route: botsRouter
        },
        {
            path: "/reporting",
            route: reportingRouter
        }
    ]
})
