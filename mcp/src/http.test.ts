import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import type { AddressInfo } from "node:net"
import { createHttpServer } from "./http"

const headers = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream"
}
const callTool = {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "get_status", arguments: {} }
}

describe("hosted MCP endpoint", () => {
    const upstreamKeys: (string | null)[] = []
    let upstream: ReturnType<typeof Bun.serve>
    let base: string
    let close: () => void

    beforeAll(async () => {
        upstream = Bun.serve({
            port: 0,
            fetch(req) {
                upstreamKeys.push(req.headers.get("x-api-key"))
                return Response.json({ success: true, response: { ok: true } })
            }
        })
        const server = createHttpServer({
            apiUrl: `http://localhost:${upstream.port}`,
            allowedHosts: ["mcp.test"]
        })
        await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve))
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
        close = () => server.close()
    })

    afterAll(() => {
        close()
        upstream.stop(true)
    })

    const post = (extra: Record<string, string>, body: unknown = callTool) =>
        fetch(`${base}/mcp`, {
            method: "POST",
            headers: { ...headers, host: "mcp.test", ...extra },
            body: JSON.stringify(body)
        })

    test("a request without a key is refused before any tool runs", async () => {
        const res = await post({})

        expect(res.status).toBe(401)
        expect(res.headers.get("www-authenticate")).toContain("Bearer")
        expect(upstreamKeys).toHaveLength(0)
    })

    test("a Host header outside the allow-list is rejected", async () => {
        const res = await post({ host: "evil.example", authorization: "Bearer k" })

        expect(res.status).toBe(403)
    })

    test("each caller's own key reaches the API, so usage and limits are theirs", async () => {
        await post({ authorization: "Bearer key-alice" })
        await post({ "x-api-key": "key-bob" })

        expect(upstreamKeys).toEqual(["key-alice", "key-bob"])
    })
})
