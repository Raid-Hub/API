import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { RaidHubClient } from "./client"
import { createRaidHubServer, DEFAULT_API_URL } from "./server"

const apiKey = process.env.RAIDHUB_API_KEY
if (!apiKey) {
    console.error("RAIDHUB_API_KEY is required. Create one at https://raidhub.io/account/api-keys")
    process.exit(1)
}

const client = new RaidHubClient(apiKey, process.env.RAIDHUB_API_URL ?? DEFAULT_API_URL)
await createRaidHubServer(client).connect(new StdioServerTransport())
