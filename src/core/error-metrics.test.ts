import { httpErrorCounter } from "@/integrations/prometheus/metrics"
import { errorHandler } from "@/middleware/error-handler"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { describe, expect, test } from "bun:test"
import express from "express"
import request from "supertest"
import { z } from "zod"
import { RaidHubRoute } from "./RaidHubRoute"

const empty = z.object({}).strict()

const failing = new RaidHubRoute({
    method: "get",
    description: "domain failure",
    params: empty,
    query: empty,
    handler: async () => RaidHubRoute.fail(ErrorCode.InstanceNotFoundError, { activityId: "1" }),
    response: {
        success: { statusCode: 200, schema: empty },
        errors: [
            {
                code: ErrorCode.InstanceNotFoundError,
                statusCode: 404,
                schema: z.object({ activityId: z.string() })
            }
        ]
    }
})

const throwing = new RaidHubRoute({
    method: "get",
    description: "unhandled failure",
    params: empty,
    query: empty,
    handler: async () => {
        throw new Error("boom")
    },
    response: { success: { statusCode: 200, schema: empty }, errors: [] }
})

const app = express()
app.use("/missing", failing.mountable)
app.use("/crash", throwing.mountable)
app.use(errorHandler)

const countFor = async (code: string) => {
    const { values } = await httpErrorCounter.get()
    return values.filter(v => v.labels.code === code).reduce((sum, v) => sum + v.value, 0)
}

describe("error counter", () => {
    test("a typed failure is counted under its ErrorCode", async () => {
        const before = await countFor(ErrorCode.InstanceNotFoundError)

        const res = await request(app).get("/missing")

        expect(res.status).toBe(404)
        expect(await countFor(ErrorCode.InstanceNotFoundError)).toBe(before + 1)
    })

    test("an unhandled throw is counted as an internal server error", async () => {
        const before = await countFor(ErrorCode.InternalServerError)

        const res = await request(app).get("/crash")

        expect(res.status).toBe(500)
        expect(await countFor(ErrorCode.InternalServerError)).toBe(before + 1)
    })
})
