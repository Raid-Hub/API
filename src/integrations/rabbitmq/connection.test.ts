import { describe, expect, mock, test } from "bun:test"

const channel = { on: () => channel, sendToQueue: () => true }
const connection = {
    on: () => connection,
    createChannel: async () => channel,
    close: async () => {}
}

let attempts = 0
mock.module("amqplib", () => ({
    default: {
        connect: async () => {
            attempts++
            if (attempts === 1) throw new Error("ECONNREFUSED")
            return connection
        }
    }
}))

const { RabbitConnection } = await import("./connection")

describe("RabbitConnection", () => {
    test("a failed first connect is retried instead of cached as ready", async () => {
        const rabbit = new RabbitConnection({ user: "u", password: "p", port: 5672 })

        const failure = await rabbit.createChannel().catch((e: Error) => e)
        expect((failure as Error).message).toBe("ECONNREFUSED")
        const created = await rabbit.createChannel()

        expect(created).toBe(channel as never)
        expect(attempts).toBe(2)
    })
})
