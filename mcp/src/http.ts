import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { RaidHubClient } from "./client"
import { createRaidHubServer } from "./server"

export type HttpOptions = {
    apiUrl: string
    /** Host header values this server answers to, lowercased. Anything else is rejected to block DNS rebinding. */
    allowedHosts: string[]
}

const jsonRpcError = (res: ServerResponse, status: number, message: string, headers = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...headers })
    res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }))
}

/** The caller's own RaidHub key: `Authorization: Bearer <key>` or `x-api-key`. It is never stored. */
export const callerKey = (req: IncomingMessage) => {
    const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "")?.[1]
    const header = req.headers["x-api-key"]
    return bearer ?? (typeof header === "string" ? header : undefined)
}

export const createHttpServer = (options: HttpOptions): Server =>
    createServer(async (req, res) => {
        const host = (req.headers.host ?? "").toLowerCase()
        if (!options.allowedHosts.includes(host)) return jsonRpcError(res, 403, "Host not allowed")

        const { pathname } = new URL(req.url ?? "/", "http://localhost")
        if (pathname === "/healthz") {
            res.writeHead(200, { "content-type": "text/plain" })
            return void res.end("ok")
        }
        if (pathname !== "/mcp") return jsonRpcError(res, 404, "Not found")

        // Every request is stateless, so there is no session to resume or close.
        if (req.method !== "POST") {
            return jsonRpcError(res, 405, "Method not allowed", { allow: "POST" })
        }

        const key = callerKey(req)
        if (!key) {
            return jsonRpcError(res, 401, "Send your RaidHub API key as a Bearer token", {
                "www-authenticate": 'Bearer realm="raidhub", error="invalid_token"'
            })
        }

        const mcp = createRaidHubServer(new RaidHubClient(key, options.apiUrl))
        const transport = new StreamableHTTPServerTransport({
            sessionIdGenerator: undefined,
            enableJsonResponse: true
        })
        res.on("close", () => {
            void transport.close()
            void mcp.close()
        })
        try {
            await mcp.connect(transport)
            await transport.handleRequest(req, res)
        } catch {
            if (!res.headersSent) jsonRpcError(res, 500, "Internal server error")
        }
    })
