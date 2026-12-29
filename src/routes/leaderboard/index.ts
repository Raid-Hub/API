import { RaidHubRouter } from "@/core/RaidHubRouter"
import { clanLeaderboardRoute } from "./clan"
import { clanLeaderboardPositionRoute } from "./clan-position"
import { leaderboardIndividualGlobalRoute } from "./individual/global"
import { leaderboardIndividualPantheonRoute } from "./individual/pantheon"
import { leaderboardIndividualRaidRoute } from "./individual/raid"
import { leaderboardTeamContestRoute } from "./team/contest"
import { leaderboardTeamCustomRoute } from "./team/custom"
import { leaderboardTeamFirstActivityVersionRoute } from "./team/first"

export const leaderboardRouter = new RaidHubRouter({
    routes: [
        {
            path: "/individual",
            route: new RaidHubRouter({
                routes: [
                    { path: "/global/:category", route: leaderboardIndividualGlobalRoute },
                    { path: "/raid/:raid/:category", route: leaderboardIndividualRaidRoute },
                    {
                        path: "/pantheon/:version/:category",
                        route: leaderboardIndividualPantheonRoute
                    }
                ]
            })
        },
        {
            path: "/team",
            route: new RaidHubRouter({
                routes: [
                    {
                        path: "/first/:activity/:version",
                        route: leaderboardTeamFirstActivityVersionRoute
                    },
                    {
                        path: "/contest/:raid",
                        route: leaderboardTeamContestRoute
                    },
                    {
                        path: "/custom/pantheon-community-race",
                        route: leaderboardTeamCustomRoute
                    }
                ]
            })
        },
        {
            path: "/clan",
            route: clanLeaderboardRoute
        },
        {
            path: "/clan/position/:groupId",
            route: clanLeaderboardPositionRoute
        }
    ]
})
