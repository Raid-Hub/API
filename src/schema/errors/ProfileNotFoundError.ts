import { registerError } from "@/core/RaidHubResponse"
import { zInt64 } from "@/schema/output"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type ProfileNotFoundError = z.input<typeof zProfileNotFoundError>
export const zProfileNotFoundError = registerError(
    ErrorCode.ProfileNotFoundError,
    z.object({
        destinyMembershipId: zInt64()
    })
)
