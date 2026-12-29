import { describe, expect, test } from "bun:test"
import express from "express"
import request from "supertest"
import { corsPreflight } from "./cors-preflight"

const app = express()
app.options("*", corsPreflight)

describe("CORS preflight", () => {
    test("allows browsers to cache preflight responses for two hours", async () => {
        const res = await request(app).options("/status")

        expect(res.status).toBe(204)
        expect(res.headers["access-control-max-age"]).toBe("7200")
        expect(res.headers["access-control-allow-origin"]).toBe("*")
        expect(res.headers["access-control-allow-headers"]).toBe("*")
    })
})
