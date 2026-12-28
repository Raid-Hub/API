import { adminProtected } from "@/auth/admin"
import { RaidHubRouter } from "@/core/RaidHubRouter"
import { adminQueryRoute } from "./query"
import { reportingRouter } from "./reporting"
import { taxisRouter } from "./taxis"

export const adminRouter = new RaidHubRouter({
    middlewares: [adminProtected],
    routes: [
        {
            path: "/query",
            route: adminQueryRoute
        },
        {
            path: "/taxis",
            route: taxisRouter
        },
        {
            path: "/reporting",
            route: reportingRouter
        }
    ]
})
