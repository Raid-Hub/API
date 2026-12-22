import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose"
import type { AddressInfo } from "node:net"
import { createHttpServer } from "./http"
import { McpTokenVerifier } from "./token-verifier"

const ISSUER = "https://auth.raidhub.io"
const RESOURCE = "https://mcp.raidhub.io"

const callTool = {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "get_status", arguments: {} }
}

describe("hosted MCP endpoint with token auth", () => {
    const upstreamKeys: (string | null)[] = []
    let upstream: ReturnType<typeof Bun.serve>
    let base: string
    let close: () => void
    let mint: (options?: {
        audience?: string
        expiresAt?: number
        kid?: boolean
    }) => Promise<string>

    beforeAll(async () => {
        const { privateKey, publicKey } = await generateKeyPair("ES256")
        const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "ES256", use: "sig" }
        mint = (options = {}) =>
            new SignJWT({ scope: "raidhub:read" })
                .setProtectedHeader({
                    alg: "ES256",
                    typ: "at+jwt",
                    ...(options.kid === false ? {} : { kid: "k1" })
                })
                .setSubject("prf_1")
                .setIssuer(ISSUER)
                .setAudience(options.audience ?? RESOURCE)
                .setIssuedAt()
                .setExpirationTime(options.expiresAt ?? "10m")
                .sign(privateKey)

        upstream = Bun.serve({
            port: 0,
            fetch(req) {
                upstreamKeys.push(req.headers.get("x-api-key"))
                return Response.json({ success: true, response: { ok: true } })
            }
        })
        const server = createHttpServer({
            apiUrl: `http://localhost:${upstream.port}`,
            allowedHosts: ["mcp.test"],
            tokens: new McpTokenVerifier({
                issuer: ISSUER,
                resource: RESOURCE,
                keys: createLocalJWKSet({ keys: [jwk] })
            })
        })
        await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
        close = () => server.close()
    })

    afterAll(() => {
        close()
        upstream.stop(true)
    })

    const post = (extra: Record<string, string>) =>
        fetch(`${base}/mcp`, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                accept: "application/json, text/event-stream",
                host: "mcp.test",
                ...extra
            },
            body: JSON.stringify(callTool)
        })

    test("a client with no credential is pointed at the resource metadata", async () => {
        const res = await post({})

        expect(res.status).toBe(401)
        expect(res.headers.get("www-authenticate")).toContain(
            `resource_metadata="${RESOURCE}/.well-known/oauth-protected-resource/mcp"`
        )
    })

    test("the protected resource metadata names the authorization server", async () => {
        for (const path of [
            "/.well-known/oauth-protected-resource",
            "/.well-known/oauth-protected-resource/mcp"
        ]) {
            const res = await fetch(`${base}${path}`, { headers: { host: "mcp.test" } })

            expect(res.status).toBe(200)
            expect(await res.json()).toMatchObject({
                resource: RESOURCE,
                authorization_servers: [ISSUER]
            })
        }
    })

    test("a valid access token is accepted and no credential is forwarded to the API", async () => {
        upstreamKeys.length = 0
        const res = await post({ authorization: `Bearer ${await mint()}` })

        expect(res.status).toBe(200)
        expect(upstreamKeys).toEqual([null])
    })

    test("a token minted for the API is refused so it cannot be replayed against this server", async () => {
        const res = await post({
            authorization: `Bearer ${await mint({ audience: "https://api.raidhub.io" })}`
        })

        expect(res.status).toBe(401)
        expect(res.headers.get("www-authenticate")).toContain('error="invalid_token"')
    })

    test("an expired token and a token without a kid are refused", async () => {
        const expired = await mint({ expiresAt: Math.floor(Date.now() / 1000) - 3600 })
        const noKid = await mint({ kid: false })

        expect((await post({ authorization: `Bearer ${expired}` })).status).toBe(401)
        expect((await post({ authorization: `Bearer ${noKid}` })).status).toBe(401)
    })

    test("an API key still works, so existing clients are not broken", async () => {
        upstreamKeys.length = 0
        await post({ "x-api-key": "key-bob" })
        await post({ authorization: "Bearer key-alice" })

        expect(upstreamKeys).toEqual(["key-bob", "key-alice"])
    })
})

describe("hosted MCP endpoint without token auth", () => {
    test("publishes no resource metadata and keeps the key-only challenge", async () => {
        const server = createHttpServer({
            apiUrl: "http://localhost:1",
            allowedHosts: ["mcp.test"]
        })
        await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

        const metadata = await fetch(`${base}/.well-known/oauth-protected-resource`, {
            headers: { host: "mcp.test" }
        })
        const challenge = await fetch(`${base}/mcp`, {
            method: "POST",
            headers: { host: "mcp.test", "content-type": "application/json" },
            body: "{}"
        })
        server.close()

        expect(metadata.status).toBe(404)
        expect(challenge.headers.get("www-authenticate")).not.toContain("resource_metadata")
    })
})
