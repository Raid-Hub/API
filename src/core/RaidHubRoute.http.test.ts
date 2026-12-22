import type { ApiClient } from "@/auth/api-keys"
import { errorHandler } from "@/middleware/error-handler"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { beforeEach, describe, expect, mock, test } from "bun:test"
import express from "express"
import request from "supertest"
import { z } from "zod"
import { RaidHubRoute } from "./RaidHubRoute"

const handlerRan = mock<() => void>()
const middlewareRan = mock<(query: unknown) => void>()
const afterRan = mock<() => Promise<void>>()

const okSchema = z.object({ value: z.number() })

const guarded = new RaidHubRoute({
    method: "get",
    description: "scoped route with validation, middleware and an after hook",
    scope: "player:private",
    params: z.object({ id: z.string().regex(/^\d+$/) }),
    query: z.object({ n: z.coerce.number() }),
    middleware: [
        (req, _res, next) => {
            middlewareRan(req.query)
            next()
        }
    ],
    handler: async ({ query }, after) => {
        handlerRan()
        after(afterRan)
        return RaidHubRoute.ok({ value: query.n })
    },
    response: { success: { statusCode: 200, schema: okSchema }, errors: [] }
})

const created = new RaidHubRoute({
    method: "post",
    description: "returns 201",
    handler: async () => RaidHubRoute.ok({ value: 1 }),
    response: { success: { statusCode: 201, schema: okSchema } }
})

const partial = new RaidHubRoute({
    method: "get",
    description: "returns 207",
    handler: async () => RaidHubRoute.ok({ value: 1 }),
    response: { success: { statusCode: 207, schema: okSchema } }
})

const typedFailure = new RaidHubRoute({
    method: "get",
    description: "declares two failures with different statuses",
    query: z.object({ which: z.enum(["conflict", "missing"]) }),
    handler: async ({ query }) =>
        query.which === "conflict"
            ? RaidHubRoute.fail(ErrorCode.InstanceNotFoundError, { activityId: "9" })
            : RaidHubRoute.fail(ErrorCode.PlayerNotFoundError, { playerId: "7" }),
    response: {
        success: { statusCode: 200, schema: okSchema },
        errors: [
            {
                code: ErrorCode.InstanceNotFoundError,
                statusCode: 409,
                schema: z.object({ activityId: z.string() })
            },
            {
                code: ErrorCode.PlayerNotFoundError,
                statusCode: 404,
                schema: z.object({ playerId: z.string() })
            }
        ]
    }
})

const undeclaredFailure = new RaidHubRoute({
    method: "get",
    description: "returns a failure code its route never declared",
    handler: async () =>
        // @ts-expect-error the route declares no errors; simulates a handler/route mismatch
        RaidHubRoute.fail(ErrorCode.PlayerNotFoundError, { playerId: "7" }),
    response: { success: { statusCode: 200, schema: okSchema }, errors: [] }
})

const throwingAfter = new RaidHubRoute({
    method: "get",
    description: "after hook throws",
    handler: async (_args, after) => {
        after(() => {
            throw new Error("after hook failed")
        })
        return RaidHubRoute.ok({ value: 5 })
    },
    response: { success: { statusCode: 200, schema: okSchema } }
})

const echoBody = new RaidHubRoute({
    method: "post",
    description: "echoes a validated body",
    body: z.object({ name: z.string() }),
    handler: async ({ body }) => RaidHubRoute.ok({ value: body.name.length }),
    response: { success: { statusCode: 200, schema: okSchema } }
})

const app = express()
app.use(express.json())
app.use((req, _res, next) => {
    const raw = req.headers["x-test-scopes"]
    if (raw !== undefined) {
        const client: ApiClient = {
            keyId: "k",
            description: null,
            scopes: raw === "" ? [] : raw.toString().split(",")
        }
        req.apiClient = client
    }
    next()
})
app.use("/created", created.mountable)
app.use("/partial", partial.mountable)
app.use("/typed", typedFailure.mountable)
app.use("/undeclared", undeclaredFailure.mountable)
app.use("/throwing-after", throwingAfter.mountable)
app.use("/echo", echoBody.mountable)
app.use("/guarded/:id", guarded.mountable)
app.use(errorHandler)

beforeEach(() => {
    handlerRan.mockClear()
    middlewareRan.mockClear()
    afterRan.mockClear()
})

describe("RaidHubRoute over HTTP: auth ordering", () => {
    test("a key lacking the route scope is refused before validation, so it cannot probe the schema", async () => {
        const res = await request(app)
            .get("/guarded/not-a-number")
            .query({ n: "abc" })
            .set("x-test-scopes", "public:read")

        expect(res.status).toBe(403)
        expect(res.body).toMatchObject({ success: false, code: "InsufficientPermissionsError" })
        expect(handlerRan).not.toHaveBeenCalled()
        expect(middlewareRan).not.toHaveBeenCalled()
    })

    test("a key carrying the route scope reaches the handler", async () => {
        const res = await request(app)
            .get("/guarded/42")
            .query({ n: "3" })
            .set("x-test-scopes", "player:private")

        expect(res.status).toBe(200)
        expect(res.body.response).toEqual({ value: 3 })
    })
})

describe("RaidHubRoute over HTTP: validation gates execution", () => {
    test("a failed validation never runs route middleware, the handler or the after hook", async () => {
        const badParams = await request(app).get("/guarded/xyz").query({ n: "1" })
        const badQuery = await request(app).get("/guarded/1").query({ n: "abc" })

        expect(badParams.status).toBe(404)
        expect(badQuery.status).toBe(400)
        expect(handlerRan).not.toHaveBeenCalled()
        expect(middlewareRan).not.toHaveBeenCalled()
        expect(afterRan).not.toHaveBeenCalled()
    })

    test("params are validated before query, so a bad path reports as not found rather than a bad request", async () => {
        const res = await request(app).get("/guarded/xyz").query({ n: "abc" })

        expect(res.status).toBe(404)
        expect(res.body.code).toBe("PathValidationError")
    })

    test("route middleware and the handler see the coerced query, not the raw strings", async () => {
        await request(app).get("/guarded/1").query({ n: "7" })

        expect(middlewareRan).toHaveBeenCalledWith({ n: 7 })
        expect(handlerRan).toHaveBeenCalledTimes(1)
    })

    test("a body missing a required field is rejected with BodyValidationError and status 400", async () => {
        const res = await request(app).post("/echo").send({})

        expect(res.status).toBe(400)
        expect(res.body.code).toBe("BodyValidationError")
        expect(res.body.error.issues[0].path).toEqual(["name"])
    })
})

describe("RaidHubRoute over HTTP: response shaping", () => {
    test("each declared failure code is sent with its own declared status and error payload", async () => {
        const conflict = await request(app).get("/typed").query({ which: "conflict" })
        const missing = await request(app).get("/typed").query({ which: "missing" })

        expect(conflict.status).toBe(409)
        expect(conflict.body).toMatchObject({
            success: false,
            code: "InstanceNotFoundError",
            error: { activityId: "9" }
        })
        expect(missing.status).toBe(404)
        expect(missing.body).toMatchObject({
            success: false,
            code: "PlayerNotFoundError",
            error: { playerId: "7" }
        })
    })

    test("the declared success status (201, 207) is what the client receives", async () => {
        expect((await request(app).post("/created")).status).toBe(201)
        expect((await request(app).get("/partial")).status).toBe(207)
    })

    test("a handler returning a code its route never declared yields a 500 envelope instead of hanging", async () => {
        const res = await request(app).get("/undeclared")

        expect(res.status).toBe(500)
        expect(res.body).toMatchObject({ success: false, code: "InternalServerError" })
    })

    test("an after hook that throws does not alter the already-sent success response", async () => {
        const res = await request(app).get("/throwing-after")

        expect(res.status).toBe(200)
        expect(res.body.response).toEqual({ value: 5 })
    })

    test("minted is an ISO timestamp on both success and failure envelopes", async () => {
        const ok = await request(app).get("/partial")
        const failed = await request(app).get("/typed").query({ which: "missing" })

        for (const body of [ok.body, failed.body]) {
            expect(new Date(body.minted).toISOString()).toBe(body.minted)
        }
    })
})
