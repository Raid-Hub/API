import { registerError } from "@/core/RaidHubResponse"
import { zInt64 } from "@/schema/output"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type NoPendingReportsError = z.input<typeof zNoPendingReportsError>
export const zNoPendingReportsError = registerError(
    ErrorCode.NoPendingReportsError,
    z.object({
        instanceId: zInt64()
    })
)
