import { RaidHubRouter } from "@/core/RaidHubRouter"
import { getBotAccountRoute, putBotAccountRoute } from "./account"
import { listBotAccountsRoute } from "./list"

export const botsRouter = new RaidHubRouter({
    routes: [
        {
            path: "/",
            route: listBotAccountsRoute
        },
        {
            path: "/:membershipId",
            route: [getBotAccountRoute, putBotAccountRoute]
        }
    ]
})
