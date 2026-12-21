import { registerError } from "@/core/RaidHubResponse"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type ApiKeyLimitError = z.input<typeof zApiKeyLimitError>
export const zApiKeyLimitError = registerError(
    ErrorCode.ApiKeyLimitError,
    z.object({
        message: z.string(),
        limit: z.number().int()
    })
)
