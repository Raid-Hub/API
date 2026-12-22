import { registerError } from "@/core/RaidHubResponse"
import { zInt64 } from "@/schema/output"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type ReportClosedError = z.input<typeof zReportClosedError>
export const zReportClosedError = registerError(
    ErrorCode.ReportClosedError,
    z.object({
        reportId: zInt64()
    })
)
