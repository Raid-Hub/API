import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import express from "express"
import request from "supertest"
import { ApiKeyStore, createVerifyApiKey } from "./api-keys"
import "./express-auth-context"

const store = ApiKeyStore.from([
    {
        description: "web",
        key: "web-key",
        origins: ["https://raidhub.io", "https://www.raidhub.io/"]
    },
    { description: "bot", key: "bot-key", origin: "*" },
    { key: "legacy-key", origin: "raidhub.io" }
])

describe("ApiKeyStore origin matching", () => {
    test("an origins list matches exactly, so lookalike hosts are rejected", () => {
        expect(store.authenticate("web-key", "https://raidhub.io")).not.toBeNull()
        expect(store.authenticate("web-key", "https://WWW.raidhub.io")).not.toBeNull()
        expect(store.authenticate("web-key", "https://raidhub.io.attacker.net")).toBeNull()
        expect(store.authenticate("web-key", "https://evilraidhub.io")).toBeNull()
    })

    test("a key restricted to origins rejects requests with no Origin header", () => {
        expect(store.authenticate("web-key", undefined)).toBeNull()
    })

    test("a wildcard key works with or without an Origin header", () => {
        expect(store.authenticate("bot-key", undefined)).not.toBeNull()
        expect(store.authenticate("bot-key", "https://anything.example")).not.toBeNull()
    })

    test("legacy regex origins keep working so existing keys are not locked out", () => {
        expect(store.authenticate("legacy-key", "https://raidhub.io")).not.toBeNull()
    })

    test("unknown and missing keys are rejected", () => {
        expect(store.authenticate("nope", "https://raidhub.io")).toBeNull()
        expect(store.authenticate(undefined, "https://raidhub.io")).toBeNull()
    })

    test("the key id identifies the key without revealing it", () => {
        const client = store.authenticate("bot-key", undefined)!

        expect(client.keyId).toMatch(/^[0-9a-f]{12}$/)
        expect(client.keyId).toBe(store.authenticate("bot-key", undefined)!.keyId)
        expect(client.keyId).not.toBe(store.authenticate("web-key", "https://raidhub.io")!.keyId)
        expect(client.description).toBe("bot")
    })
})

describe("verifyApiKey middleware", () => {
    const original = process.env.PROD
    beforeEach(() => {
        process.env.PROD = "true"
    })
    afterEach(() => {
        if (original === undefined) delete process.env.PROD
        else process.env.PROD = original
    })

    const app = express()
    app.use(createVerifyApiKey(Promise.resolve(store)))
    app.get("/", (req, res) => void res.json({ keyId: req.apiClient?.keyId ?? null }))

    test("a valid key reaches the handler with its client identity attached", async () => {
        const res = await request(app).get("/").set("x-api-key", "bot-key")

        expect(res.status).toBe(200)
        expect(res.body.keyId).toBe(store.authenticate("bot-key", undefined)!.keyId)
    })

    test("a rejected request never has the supplied key echoed back", async () => {
        const res = await request(app).get("/").set("x-api-key", "stolen-or-typo-key")

        expect(res.status).toBe(401)
        expect(res.body.error).toMatchObject({ message: "Invalid API Key", apiKey: null })
        expect(JSON.stringify(res.body)).not.toContain("stolen-or-typo-key")
    })

    test("a missing key is reported as missing", async () => {
        const res = await request(app).get("/")

        expect(res.status).toBe(401)
        expect(res.body.error.message).toBe("Missing API Key")
    })
})
