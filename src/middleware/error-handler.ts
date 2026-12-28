import { QueryTimeoutError } from "@/integrations/postgres/shared"
import { httpErrorCounter } from "@/integrations/prometheus/metrics"
import { Logger } from "@/lib/utils/logging"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { InternalServerError } from "@/schema/errors/InternalServerError"
import { ErrorRequestHandler } from "express"
import { RaidHubLocals } from "./types"

const logger = new Logger("CATCH_ALL_ERROR_HANDLER")

// This is the final middleware run, so it cannot point to next
export const errorHandler: ErrorRequestHandler = (err: Error, req, res, __) => {
    if (err.name === "AbortError" && res.destroyed) return

    if (err instanceof QueryTimeoutError) {
        const route = (res.locals as Partial<RaidHubLocals>)._routePath ?? "unmatched"
        httpErrorCounter.labels(route, ErrorCode.ServiceUnavailableError).inc()
        logger.warn("QUERY_TIMEOUT", err, { method: req.method, route, operation: err.operation })
        res.status(503).send({
            minted: new Date(),
            success: false,
            code: ErrorCode.ServiceUnavailableError,
            error: { serviceName: "postgres", message: "The query took too long, try again later" }
        })
        return
    }

    const route = (res.locals as Partial<RaidHubLocals>)._routePath ?? "unmatched"
    httpErrorCounter.labels(route, ErrorCode.InternalServerError).inc()

    logger.error("UNHANDLED_ERROR", err, {
        method: req.method,
        path: req.path,
        endpoint: req.url,
        route,
        error_code: ErrorCode.InternalServerError
    })

    const response: InternalServerError = {
        minted: new Date(),
        success: false,
        code: ErrorCode.InternalServerError,
        error: {
            message: process.env.PROD ? "Internal Server Error" : err.message
        }
    }
    res.status(500).send(response)
}
