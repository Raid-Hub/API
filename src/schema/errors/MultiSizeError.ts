import { registerError } from "@/core/RaidHubResponse"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type MultiSizeError = z.input<typeof zMultiSizeError>
export const zMultiSizeError = registerError(
    ErrorCode.MultiSizeError,
    z.object({
        message: z.string(),
        min: z.number().int(),
        max: z.number().int(),
        count: z.number().int()
    })
)
