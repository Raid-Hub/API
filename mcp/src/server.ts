import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import pkg from "../package.json"
import { RaidHubClient } from "./client"
import { RaidHubTools } from "./tools"

export const DEFAULT_API_URL = "https://api.raidhub.io"

export const createRaidHubServer = (client: RaidHubClient) => {
    const server = new McpServer({ name: "raidhub", title: "RaidHub", version: pkg.version })
    new RaidHubTools(client).register(server)
    return server
}
