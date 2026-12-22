import { registerError } from "@/core/RaidHubResponse"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type BadgeNotFoundError = z.input<typeof zBadgeNotFoundError>
export const zBadgeNotFoundError = registerError(
    ErrorCode.BadgeNotFoundError,
    z.object({
        badgeId: z.string()
    })
)
