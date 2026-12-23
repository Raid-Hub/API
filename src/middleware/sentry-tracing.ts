import * as Sentry from "@sentry/bun"
import { RequestHandler } from "express"
import { RaidHubLocals } from "./types"

/**
 * Starts one http.server transaction per Express request. Bun's node:http server never publishes
 * the diagnostics channel events Sentry's http integration listens to, so Express traffic is
 * otherwise invisible to tracing. Must be mounted before any other middleware.
 */
export const sentryTracing: RequestHandler = (req, res, next) => {
    if (!Sentry.isEnabled()) {
        next()
        return
    }

    Sentry.continueTrace(
        {
            sentryTrace: req.header("sentry-trace"),
            baggage: req.header("baggage")
        },
        () =>
            Sentry.startSpanManual(
                {
                    name: `${req.method} unmatched`,
                    op: "http.server",
                    forceTransaction: true,
                    attributes: {
                        [Sentry.SEMANTIC_ATTRIBUTE_SENTRY_ORIGIN]: "auto.http.express.manual",
                        [Sentry.SEMANTIC_ATTRIBUTE_SENTRY_SOURCE]: "route",
                        "http.request.method": req.method
                    }
                },
                span => {
                    // "close" fires for aborted connections as well as completed responses.
                    res.once("close", () => {
                        const route =
                            (res.locals as Partial<RaidHubLocals>)._routePath ?? "unmatched"
                        span.updateName(`${req.method} ${route}`)
                        span.setAttribute("http.route", route)
                        Sentry.setHttpStatus(span, res.statusCode)
                        span.end()
                    })
                    next()
                }
            )
    )
}
