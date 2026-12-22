import { registerError } from "@/core/RaidHubResponse"
import { zInt64 } from "@/schema/output"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type AccountNotLinkedError = z.input<typeof zAccountNotLinkedError>
export const zAccountNotLinkedError = registerError(
    ErrorCode.AccountNotLinkedError,
    z.object({
        destinyMembershipId: zInt64()
    })
)
