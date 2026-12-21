import { RaidHubRouter } from "@/core/RaidHubRouter"
import { createDeveloperKeyRoute, listDeveloperKeysRoute, revokeDeveloperKeyRoute } from "./keys"

export const developerRouter = new RaidHubRouter({
    routes: [
        { path: "/keys", route: listDeveloperKeysRoute },
        { path: "/keys", route: createDeveloperKeyRoute },
        { path: "/keys/:keyId", route: revokeDeveloperKeyRoute }
    ]
})
