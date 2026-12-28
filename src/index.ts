import "@/lib/extensions"
import "@/lib/instrument"

import compression from "compression"
import express, { Router, static as expressStatic, json } from "express"
import path from "path"
import { verifyApiKey } from "./auth/api-keys"
import { attachDiscordContext } from "./auth/discord-context"
import { attachUserAuth } from "./auth/user-context"
import { servePrometheus } from "./integrations/prometheus/server"
import { Logger } from "./lib/utils/logging"
import { errorHandler } from "./middleware/error-handler"
import { clientLimiter, rateLimit } from "./middleware/rate-limit"
import { sentryTracing } from "./middleware/sentry-tracing"
import { varyOrigin } from "./middleware/vary-origin"
import { router } from "./routes"

const logger = new Logger("API_INITIALIZER")

const port = Number(process.env.PORT || 8000)

const app = express()

if (!process.env.PROD) {
    // serve static files for development
    const staticRouter = Router()
    app.use("/static", staticRouter)
    staticRouter.use("/docs", expressStatic(path.join(__dirname, "..", "open-api", "index.html")))
    staticRouter.use(
        "/openapi",
        expressStatic(path.join(__dirname, "..", "open-api", "openapi.json"))
    )
    staticRouter.use(
        "/coverage",
        expressStatic(path.join(__dirname, "..", "coverage", "index.html"))
    )
}

// handle OPTIONS pre-flight requests before any other middleware
app.options("*", (req, res) => {
    if (req.path.startsWith("/admin")) {
        res.header("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS")
    } else if (req.path.startsWith("/developer")) {
        res.header("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS")
    } else {
        res.header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
    }
    res.header("Access-Control-Allow-Origin", "*")
    res.header("Access-Control-Allow-Headers", "*")
    res.sendStatus(204)
})

// parse incoming request body with json, apply the router, handle any uncaught errors
app.use(
    sentryTracing,
    varyOrigin,
    verifyApiKey,
    rateLimit(clientLimiter, "requestsPerMinute"),
    attachUserAuth,
    attachDiscordContext,
    json(),
    compression(),
    router.mountable,
    errorHandler
)

// Start the server
app.listen(port, () => {
    logger.info("SERVER_STARTED", {
        port: port,
        status: "ready"
    })
    servePrometheus()
})
