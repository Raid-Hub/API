import { RaidHubRoute } from "@/core/RaidHubRoute"
import { errorHandler } from "@/middleware/error-handler"
import { describe, expect, test } from "bun:test"
import express from "express"
import type { Pool } from "pg"
import request from "supertest"
import { z } from "zod"
import { readerMethods } from "./reader"

const SIMULATED_SLOW_QUERY_MS = 5000

/**
 * A pg Pool with no connection. A query whose SQL says SLOW takes five simulated seconds and is
 * cancelled with Postgres's query_canceled code when the session's statement_timeout, set by
 * SET LOCAL inside a transaction, is shorter than that.
 */
const createTimeoutFakePool = () => {
    const statements: string[] = []
    const released: Array<Error | undefined> = []
    let localTimeoutMs = 0

    const client = {
        async query(sql: string) {
            statements.push(sql)
            const setLocal = /^SET LOCAL statement_timeout = (\d+)$/.exec(sql)
            if (setLocal) localTimeoutMs = Number(setLocal[1])
            if (sql === "COMMIT" || sql === "ROLLBACK") localTimeoutMs = 0
            if (
                sql.includes("SLOW") &&
                localTimeoutMs > 0 &&
                localTimeoutMs < SIMULATED_SLOW_QUERY_MS
            ) {
                throw Object.assign(new Error("canceling statement due to statement timeout"), {
                    code: "57014"
                })
            }
            return { rows: [{ ok: true }] }
        },
        release(err?: Error) {
            released.push(err)
        }
    }
    const pool = { connect: async () => client, query: client.query }

    return { reader: readerMethods(pool as unknown as Pool), statements, released }
}

const empty = z.object({}).strict()

const buildApp = (reader: ReturnType<typeof readerMethods>) => {
    const route = new RaidHubRoute({
        method: "get",
        description: "budgeted query",
        params: empty,
        query: z.object({ slow: z.string().optional() }),
        handler: async req => {
            const rows = await reader.queryRows<{ ok: boolean }>(
                req.query.slow ? "SELECT SLOW" : "SELECT 1",
                { timeoutMillis: 1000 }
            )
            return RaidHubRoute.ok({ rows: rows.length })
        },
        response: {
            success: { statusCode: 200, schema: z.object({ rows: z.number() }) },
            errors: []
        }
    })
    const app = express()
    app.use("/budgeted", route.mountable)
    app.use(errorHandler)
    return app
}

describe("per-query statement budget", () => {
    test("a query over its budget answers 503 ServiceUnavailableError instead of hanging or a 500", async () => {
        const { reader } = createTimeoutFakePool()

        const res = await request(buildApp(reader)).get("/budgeted?slow=1")

        expect(res.status).toBe(503)
        expect(res.body.code).toBe("ServiceUnavailableError")
    })

    test("a query under its budget is unaffected", async () => {
        const { reader } = createTimeoutFakePool()

        const res = await request(buildApp(reader)).get("/budgeted")

        expect(res.status).toBe(200)
        expect(res.body.response.rows).toBe(1)
    })

    test("a timed-out query is rolled back so the pooled connection is reusable", async () => {
        const { reader, statements, released } = createTimeoutFakePool()

        await request(buildApp(reader)).get("/budgeted?slow=1")

        expect(statements.at(-1)).toBe("ROLLBACK")
        expect(released).toEqual([undefined])
    })
})
