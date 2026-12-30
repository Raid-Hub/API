import { zNaturalNumber, zUInt32 } from "@/schema/output"
import { z } from "zod"
import { zInstance } from "./Instance"
import { zInstanceMetadata } from "./InstanceMetadata"
import { zInstancePlayerExtended } from "./InstancePlayerExtended"

/** Route response schema; registered via route's registerResponse(path, schema), not here. */
export type InstanceExtended = z.input<typeof zInstanceExtended>
export const zInstanceExtended = zInstance
    .extend({
        leaderboardRank: zNaturalNumber().nullable(),
        isGauntletRace: z.boolean(),
        metadata: zInstanceMetadata,
        modifierHashes: z.array(zUInt32()).nullable().openapi({
            description:
                "Hashes of the activity modifiers, such as surges, in force on this raid and difficulty when the run started. Null when none were recorded."
        }),
        players: z.array(zInstancePlayerExtended)
    })
    .openapi({
        example: undefined
    })
