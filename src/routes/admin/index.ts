import { adminProtected } from "@/auth/admin"
import { RaidHubRouter } from "@/core/RaidHubRouter"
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
        { path: "/vanity", route: listVanitiesRoute },
        { path: "/vanity/:destinyMembershipId", route: setVanityRoute },
        { path: "/vanity/:vanity", route: deleteVanityRoute }
    ]
})
