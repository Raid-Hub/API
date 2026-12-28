import { registerError } from "@/core/RaidHubResponse"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type TaxiAccountInUseError = z.input<typeof zTaxiAccountInUseError>
export const zTaxiAccountInUseError = registerError(
    ErrorCode.TaxiAccountInUseError,
    z.object({
        message: z.string()
    })
)
