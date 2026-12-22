import { describe, expect, test } from "bun:test"
import express from "express"
import request from "supertest"
import { cacheControl } from "./cache-control"

const app = express()

app.use("/test", cacheControl(30), (req: express.Request, res: express.Response) => {
    if (req.query.good === "true") {
        res.status(200).json({
            message: "Hello World"
        })
    } else {
        res.status(503).json({
            message: "Goodbye World"
        })
    }
})

describe("cache control", () => {
    test("cache on 200", async () => {
        const res = await request(app).get("/test").query({ good: "true" })

        expect(res.status).toBe(200)
        expect(res.headers).toMatchObject({
            "cache-control": "max-age=30"
        })
    })

    test("no cache on error", async () => {
        const res = await request(app).get("/test").query({ good: "false" })

        expect(res.status).toBe(503)
        expect(res.headers["cache-control"]).toBeUndefined()
    })

    test("anonymous responses are public and vary on caller headers", async () => {
        const res = await request(app).get("/test").query({ good: "true" })

        expect(res.headers["cache-control"]).toBe("max-age=30")
        expect(res.headers.vary).toContain("Authorization")
        expect(res.headers.vary).toContain("Origin")
    })

    test("authenticated responses are private so shared caches never store them", async () => {
        const res = await request(app)
            .get("/test")
            .query({ good: "true" })
            .set("Authorization", "Bearer abc")

        expect(res.headers["cache-control"]).toBe("private, max-age=30")
    })

    test("max-age can depend on the request, and credentialed responses stay private", async () => {
        const dynamic = express()
        dynamic.use(
            "/t",
            cacheControl<unknown, unknown, unknown, { cursor?: string }>(req =>
                req.query.cursor ? 86400 : 30
            ),
            (_req, res) => void res.json({ ok: true })
        )

        const first = await request(dynamic).get("/t")
        const paged = await request(dynamic)
            .get("/t")
            .query({ cursor: "x" })
            .set("Authorization", "Bearer a")

        expect(first.headers["cache-control"]).toBe("max-age=30")
        expect(paged.headers["cache-control"]).toBe("private, max-age=86400")
        expect(paged.headers.vary).toContain("Authorization")
    })
})
