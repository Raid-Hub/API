import { zISO8601DateString, zNaturalNumber } from "@/schema/output"
import { registry } from "@/schema/registry"
import { z } from "zod"

export type SeasonDefinition = z.input<typeof zSeasonDefinition>
export const zSeasonDefinition = registry.register(
    "SeasonDefinition",
    z
        .object({
            id: zNaturalNumber(),
            name: z.string(),
            shortName: z.string(),
            dlc: z.string().openapi({ description: "The expansion the season belongs to" }),
            startDate: zISO8601DateString()
        })
        .strict()
        .openapi({
            description:
                "A season in the RaidHub database. It runs until the next season's start date.",
            examples: [
                {
                    id: 1,
                    name: "Red War",
                    shortName: "Red War",
                    dlc: "Vanilla",
                    startDate: new Date("2017-09-06T09:00:00Z")
                },
                {
                    id: 3,
                    name: "Warmind",
                    shortName: "Warmind",
                    dlc: "Warmind",
                    startDate: new Date("2018-05-08T18:00:00Z")
                }
            ]
        })
)
