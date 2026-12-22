import { registerError } from "@/core/RaidHubResponse"
import { zInt64 } from "@/schema/output"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type ReportLimitError = z.input<typeof zReportLimitError>
export const zReportLimitError = registerError(
    ErrorCode.ReportLimitError,
    z.object({
        instanceId: zInt64(),
        limit: z.number().int()
    })
)
