import { registerError } from "@/core/RaidHubResponse"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type MultiNotFoundError = z.input<typeof zMultiNotFoundError>
export const zMultiNotFoundError = registerError(
    ErrorCode.MultiNotFoundError,
    z.object({
        multiId: z.string()
    })
)
