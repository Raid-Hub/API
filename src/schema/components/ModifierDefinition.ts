import { zUInt32 } from "@/schema/output"
import { registry } from "@/schema/registry"
import { z } from "zod"

export type ModifierDefinition = z.input<typeof zModifierDefinition>
export const zModifierDefinition = registry.register(
    "ModifierDefinition",
    z
        .object({
            hash: zUInt32(),
            name: z.string(),
            description: z.string(),
            iconPath: z.string().nullable()
        })
        .strict()
)
