import { registerError } from "@/core/RaidHubResponse"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type ApiKeyNotFoundError = z.input<typeof zApiKeyNotFoundError>
export const zApiKeyNotFoundError = registerError(
    ErrorCode.ApiKeyNotFoundError,
    z.object({
        keyId: z.string()
    })
)
