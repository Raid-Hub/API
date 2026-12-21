import { afterEach, describe, expect, jest, mock, test } from "bun:test"

const channel = { on: () => channel, sendToQueue: () => true }
const connection = {
    on: () => connection,
    createChannel: async () => channel,
    close: async () => {}
}

let attempts = 0
let hangFirst = false
mock.module("amqplib", () => ({
    default: {
        connect: async () => {
            attempts++
            if (hangFirst && attempts === 1) return new Promise(() => {})
            if (!hangFirst && attempts === 1) throw new Error("ECONNREFUSED")
            return connection
        }
    }
}))

const clock = jest as unknown as {
    useFakeTimers(): void
    useRealTimers(): void
    advanceTimersByTime(ms: number): void
}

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

    describe("a connect that never settles", () => {
        afterEach(() => clock.useRealTimers())

        test("times out and the next call connects again instead of waiting forever", async () => {
            attempts = 0
            hangFirst = true
            clock.useFakeTimers()
            const rabbit = new RabbitConnection({ user: "u", password: "p", port: 5672 })

            const first = rabbit.createChannel().catch((e: Error) => e)
            clock.advanceTimersByTime(10_000)
            expect(((await first) as Error).message).toBe("RabbitMQ connect timed out")

            const created = await rabbit.createChannel()
            expect(created).toBe(channel as never)
            expect(attempts).toBe(2)
        })
    })
})
