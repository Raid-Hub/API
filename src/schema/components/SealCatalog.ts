import { zNaturalNumber, zNumericalRecordKey, zUInt32 } from "@/schema/output"
import { registry } from "@/schema/registry"
import { z } from "zod"

export type RaidSeal = z.input<typeof zRaidSeal>
export const zRaidSeal = registry.register(
    "RaidSeal",
    z
        .object({
            key: z.string(),
            activityIds: z.array(zNaturalNumber()).min(1).openapi({
                description: "RaidHub activities the seal covers; the first one names it"
            }),
            recordHash: zUInt32().openapi({
                description: "Bungie record that says whether a player holds the seal"
            }),
            title: z.string(),
            icon: z.string().openapi({ description: "Path on bungie.net" }),
            legacy: z.boolean().openapi({ description: "The seal can no longer be earned" }),
            triumphs: z.array(zUInt32()),
            otherTriumphs: z
                .array(zUInt32())
                .openapi({ description: "Triumphs of the raid that are not part of the seal" })
        })
        .strict()
)

export type SealTriumph = z.input<typeof zSealTriumph>
export const zSealTriumph = registry.register(
    "SealTriumph",
    z
        .object({
            name: z.string(),
            description: z.string(),
            icon: z.string().nullable(),
            objectives: z
                .record(zNumericalRecordKey("uint32"), z.string())
                .openapi({ description: "Label of each Bungie objective hash" })
        })
        .strict()
)
