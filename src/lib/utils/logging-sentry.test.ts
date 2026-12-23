import * as Sentry from "@sentry/bun"
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test"
import { Logger } from "./logging"

const env = process.env as Record<string, string | undefined>

describe("Logger Sentry tags", () => {
    const originalDsn = env.SENTRY_DSN
    const originalNodeEnv = env.NODE_ENV
    const events: Sentry.ErrorEvent[] = []
    let logger: Logger

    beforeAll(() => {
        env.SENTRY_DSN = "http://public@localhost/1"
        Sentry.init({
            dsn: env.SENTRY_DSN,
            tracesSampleRate: 1,
            defaultIntegrations: false,
            beforeSend: event => {
                events.push(event)
                return null
            }
        })

        // Logger decides at construction whether it is under test, where it stays silent.
        env.NODE_ENV = "development"
        logger = new Logger("TAG_TEST")
        env.NODE_ENV = originalNodeEnv
    })

    afterAll(async () => {
        await Sentry.close()
        if (originalDsn === undefined) delete env.SENTRY_DSN
        else env.SENTRY_DSN = originalDsn
    })

    beforeEach(() => {
        events.length = 0
    })

    test("route and error_code fields become tags on that event only", async () => {
        logger.error("TAGGED", new Error("a"), {
            route: "/clan/:groupId",
            error_code: "BungieError"
        })
        logger.error("UNTAGGED", new Error("b"), { path: "/x" })
        await Sentry.flush(1000)

        expect(events).toHaveLength(2)
        expect(events[0].tags).toMatchObject({ route: "/clan/:groupId", error_code: "BungieError" })
        expect(events[1].tags).not.toHaveProperty("route")
        expect(events[1].tags).not.toHaveProperty("error_code")
    })
})
