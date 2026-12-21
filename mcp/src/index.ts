#!/usr/bin/env bun
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { RaidHubClient } from "./client"
import { RaidHubTools } from "./tools"

const apiKey = process.env.RAIDHUB_API_KEY
if (!apiKey) {
    console.error("RAIDHUB_API_KEY is required")
    process.exit(1)
}

const server = new McpServer({ name: "raidhub", version: "0.1.0" })
new RaidHubTools(
    new RaidHubClient(apiKey, process.env.RAIDHUB_API_URL ?? "https://api.raidhub.io")
).register(server)

await server.connect(new StdioServerTransport())
