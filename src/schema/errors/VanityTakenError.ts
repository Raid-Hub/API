import { registerError } from "@/core/RaidHubResponse"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type VanityTakenError = z.input<typeof zVanityTakenError>
export const zVanityTakenError = registerError(
    ErrorCode.VanityTakenError,
    z.object({
        vanity: z.string()
    })
)
