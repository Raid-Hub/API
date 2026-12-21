import { registerError } from "@/core/RaidHubResponse"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type RateLimitError = z.input<typeof zRateLimitError>
export const zRateLimitError = registerError(
    ErrorCode.RateLimitError,
    z.object({
        message: z.string(),
        retryAfterSeconds: z.number().int().positive()
    })
)
