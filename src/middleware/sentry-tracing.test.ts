import * as Sentry from "@sentry/bun"
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test"
import express from "express"
import request from "supertest"
import { sentryTracing } from "./sentry-tracing"

describe("sentryTracing middleware", () => {
    const transactions: Sentry.Event[] = []

    const app = express()
    app.use(sentryTracing)
    app.get("/player/:membershipId", (req, res) => {
        res.locals._routePath = "/player/:membershipId"
        res.status(200).send({ id: req.params.membershipId })
    })

    beforeAll(() => {
        Sentry.init({
            dsn: "http://public@localhost/1",
            tracesSampleRate: 1,
            defaultIntegrations: false,
            beforeSendTransaction: event => {
                transactions.push(event)
                return null
            }
        })
    })

    afterAll(async () => {
        await Sentry.close()
    })

    beforeEach(() => {
        transactions.length = 0
    })

    test("an Express request becomes a transaction named by its route template, not the raw path", async () => {
        await request(app).get("/player/4611686018467")
        await Sentry.flush(1000)

        expect(transactions).toHaveLength(1)
        expect(transactions[0].transaction).toBe("GET /player/:membershipId")
        expect(transactions[0].contexts?.trace?.op).toBe("http.server")
        expect(transactions[0].contexts?.trace?.data?.["http.response.status_code"]).toBe(200)
    })

    test("a request that matches no route is grouped under unmatched", async () => {
        await request(app).get("/does/not/exist/123")
        await Sentry.flush(1000)

        expect(transactions).toHaveLength(1)
        expect(transactions[0].transaction).toBe("GET unmatched")
    })

    test("an incoming sentry-trace header continues the caller's trace", async () => {
        const traceId = "0af7651916cd43dd8448eb211c80319c"
        await request(app).get("/player/1").set("sentry-trace", `${traceId}-b9c7c989f97918e1-1`)
        await Sentry.flush(1000)

        expect(transactions).toHaveLength(1)
        expect(transactions[0].contexts?.trace?.trace_id).toBe(traceId)
    })
})
