import { registerError } from "@/core/RaidHubResponse"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type BadgeExistsError = z.input<typeof zBadgeExistsError>
export const zBadgeExistsError = registerError(
    ErrorCode.BadgeExistsError,
    z.object({
        badgeId: z.string()
    })
)
