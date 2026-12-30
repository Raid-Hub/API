import { Client } from "@modelcontextprotocol/sdk/client/index.js"
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js"
import { expect, test } from "bun:test"
import { RaidHubClient } from "./client"
import { createRaidHubServer } from "./server"

test("every tool is declared read-only, so clients do not treat it as destructive", async () => {
    const server = createRaidHubServer(new RaidHubClient("k", "https://api.test"))
    const client = new Client({ name: "test", version: "0" })
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
    await Promise.all([server.connect(serverSide), client.connect(clientSide)])

    const { tools } = await client.listTools()

    expect(tools.length).toBeGreaterThan(0)
    for (const tool of tools) {
        expect(tool.annotations?.readOnlyHint, tool.name).toBe(true)
        expect(tool.annotations?.destructiveHint, tool.name).toBe(false)
        expect(tool.title, tool.name).toBeTruthy()
    }
})
