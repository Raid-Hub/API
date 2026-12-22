import { registerError } from "@/core/RaidHubResponse"
import { zInt64 } from "@/schema/output"
import { z } from "zod"
import { ErrorCode } from "./ErrorCode"

export type ReportNotFoundError = z.input<typeof zReportNotFoundError>
export const zReportNotFoundError = registerError(
    ErrorCode.ReportNotFoundError,
    z.object({
        reportId: zInt64()
    })
)
