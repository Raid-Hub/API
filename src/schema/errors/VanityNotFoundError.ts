import { registerError } from "@/core/RaidHubResponse"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type VanityNotFoundError = z.input<typeof zVanityNotFoundError>
export const zVanityNotFoundError = registerError(
    ErrorCode.VanityNotFoundError,
    z.object({
        vanity: z.string()
    })
)
