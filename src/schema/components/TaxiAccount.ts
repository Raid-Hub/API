import { zISO8601DateString, zWholeNumber } from "@/schema/output"
import { registry } from "@/schema/registry"
import { z } from "zod"
import { zPlayerInfo } from "./PlayerInfo"

export type TaxiAccount = z.input<typeof zTaxiAccount>
export const zTaxiAccount = registry.register(
    "TaxiAccount",
    z.object({
        playerInfo: zPlayerInfo,
        status: z.enum(["candidate", "approved", "rejected"]).nullable(),
        decidedAt: zISO8601DateString().nullable(),
        recountedAt: zISO8601DateString().nullable(),
        runs: zWholeNumber(),
        completions: zWholeNumber(),
        medianSecondsPlayed: z.number().nullable(),
        affectedRuns: zWholeNumber()
    })
)
