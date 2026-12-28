import { registry } from "@/schema/registry"
import { z } from "zod"
import { zInstanceForPlayer } from "./InstanceForPlayer"

export type SharedInstance = z.input<typeof zSharedInstance>
export const zSharedInstance = registry.register(
    "SharedInstance",
    zInstanceForPlayer
        .extend({
            clearedTogether: z.boolean().openapi({
                description: "Whether both players completed the instance"
            })
        })
        .openapi({
            example: undefined
        })
)
