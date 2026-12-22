import { RaidHubRouter } from "@/core/RaidHubRouter"
import { profileBadgesRoute } from "./badges"
import { profileByDestinyIdRoute, profileByVanityRoute } from "./lookup"

export const profileRouter = new RaidHubRouter({
    routes: [
        { path: "/vanity/:vanity", route: profileByVanityRoute },
        { path: "/destiny/:destinyMembershipId", route: profileByDestinyIdRoute },
        { path: "/destiny/:destinyMembershipId/badges", route: profileBadgesRoute }
    ]
})
