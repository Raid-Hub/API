import { zNaturalNumber } from "@/schema/output"
import { z } from "zod"
import { zInstance } from "./Instance"
import { zInstanceMetadata } from "./InstanceMetadata"
import { zInstancePlayerExtended } from "./InstancePlayerExtended"
import { zPlayerInfo } from "./PlayerInfo"

/** Route response schema; registered via route's registerResponse(path, schema), not here. */
export type InstanceExtended = z.input<typeof zInstanceExtended>
export const zInstanceExtended = zInstance
    .extend({
        leaderboardRank: zNaturalNumber().nullable(),
        isGauntletRace: z.boolean(),
        metadata: zInstanceMetadata,
        players: z.array(zInstancePlayerExtended),
        taxis: z.array(zPlayerInfo).openapi({
            description:
                "Approved taxi accounts that dropped into the run and left early. They are not in players or playerCount."
        })
    })
    .openapi({
        example: undefined
    })
