import { registry } from "@/schema/registry"
import { z } from "zod"
import { zInstanceCharacter } from "./InstanceCharacter"
import { zInstancePlayer } from "./InstancePlayer"
import { zPlayerInfo } from "./PlayerInfo"

export type InstancePlayerExtended = z.input<typeof zInstancePlayerExtended>
export const zInstancePlayerExtended = registry.register(
    "InstancePlayerExtended",
    zInstancePlayer
        .extend({
            playerInfo: zPlayerInfo,
            characters: z.array(zInstanceCharacter),
            isExcludedTaxi: z.boolean().openapi({
                description:
                    "True when this player is an approved taxi that left the run early. These players are not counted in playerCount; clients should hide them from the player list."
            })
        })
        .openapi({
            example: undefined
        })
)
