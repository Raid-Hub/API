import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import { RaidHubClient } from "./client"
import { createRaidHubServer } from "./server"
import { McpTokenVerifier } from "./token-verifier"

export type HttpOptions = {
    apiUrl: string
    /** Host header values this server answers to, lowercased. Anything else is rejected to block DNS rebinding. */
    allowedHosts: string[]
    /** Accept auth-service access tokens as well as API keys. Off when absent. */
    tokens?: McpTokenVerifier | null
}

const jsonRpcError = (res: ServerResponse, status: number, message: string, headers = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...headers })
    res.end(JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }))
}

const bearerValue = (req: IncomingMessage) =>
    /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "")?.[1]

/** The caller's own RaidHub key: `Authorization: Bearer <key>` or `x-api-key`. It is never stored. */
export const callerKey = (req: IncomingMessage) => {
    const bearer = bearerValue(req)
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
        if (
            options.tokens &&
            req.method === "GET" &&
            pathname.startsWith("/.well-known/oauth-protected-resource")
        ) {
            res.writeHead(200, {
                "content-type": "application/json",
                "access-control-allow-origin": "*"
            })
            return void res.end(JSON.stringify(options.tokens.metadata()))
        }
        if (pathname !== "/mcp") return jsonRpcError(res, 404, "Not found")

        // Every request is stateless, so there is no session to resume or close.
        if (req.method !== "POST") {
            return jsonRpcError(res, 405, "Method not allowed", { allow: "POST" })
        }

        const challenge = (error?: "invalid_token") =>
            options.tokens
                ? `Bearer realm="raidhub", resource_metadata="${options.tokens.metadataUrl()}"${
                      error ? `, error="${error}"` : ""
                  }`
                : 'Bearer realm="raidhub", error="invalid_token"'

        const bearer = bearerValue(req)
        let key: string | undefined
        if (bearer && McpTokenVerifier.isAccessToken(bearer)) {
            if (!options.tokens || !(await options.tokens.verify(bearer))) {
                return jsonRpcError(res, 401, "Invalid or expired access token", {
                    "www-authenticate": challenge("invalid_token")
                })
            }
        } else {
            key = callerKey(req)
            if (!key) {
                return jsonRpcError(res, 401, "Send a RaidHub access token or API key", {
                    "www-authenticate": challenge(options.tokens ? undefined : "invalid_token")
                })
            }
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
