import { createHttpServer } from "./http"
import { DEFAULT_API_URL } from "./server"
import { McpTokenVerifier } from "./token-verifier"

const port = Number(process.env.PORT ?? 8788)
const allowedHosts = (process.env.MCP_ALLOWED_HOSTS ?? `localhost:${port},127.0.0.1:${port}`)
    .split(",")
    .map(host => host.trim().toLowerCase())

createHttpServer({
    apiUrl: process.env.RAIDHUB_API_URL ?? DEFAULT_API_URL,
    allowedHosts,
    tokens: McpTokenVerifier.fromEnv()
}).listen(port, "127.0.0.1", () => console.error(`raidhub-mcp listening on 127.0.0.1:${port}`))
