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
                "Hashes of the activity modifiers, such as surges, on a Master raid when the run started. Null for other difficulties, and when none were recorded for that time."
        }),
        players: z.array(zInstancePlayerExtended)
    })
    .openapi({
        example: undefined
    })
