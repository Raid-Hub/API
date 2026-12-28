import { RaidHubRouter } from "@/core/RaidHubRouter"
import { deleteTaxiAccountRoute, getTaxiAccountRoute, putTaxiAccountRoute } from "./account"
import { listTaxiAccountsRoute } from "./list"

export const taxisRouter = new RaidHubRouter({
    routes: [
        {
            path: "/",
            route: listTaxiAccountsRoute
        },
        {
            path: "/:membershipId",
            route: [getTaxiAccountRoute, putTaxiAccountRoute, deleteTaxiAccountRoute]
        }
    ]
})
