import { afterEach, describe, expect, jest, mock, setSystemTime, spyOn, test } from "bun:test"

const channel = { on: () => channel, sendToQueue: () => true }
const connection = {
    on: () => connection,
    createChannel: async () => channel,
    close: async () => {}
}

let attempts = 0
let hangFirst = false
let brokerDown = false
let failFirst = false
mock.module("amqplib", () => ({
    default: {
        connect: async () => {
            attempts++
            if (brokerDown) throw new Error("ECONNREFUSED")
            if (hangFirst && attempts === 1) return new Promise(() => {})
            if (failFirst && attempts === 1) throw new Error("ECONNREFUSED")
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
        failFirst = true
        const rabbit = new RabbitConnection({
            user: "u",
            password: "p",
            port: 5672,
            initialBackoffMs: 0
        })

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
            failFirst = false
            hangFirst = true
            clock.useFakeTimers()
            const rabbit = new RabbitConnection({
                user: "u",
                password: "p",
                port: 5672,
                initialBackoffMs: 0
            })

            const first = rabbit.createChannel().catch((e: Error) => e)
            clock.advanceTimersByTime(10_000)
            expect(((await first) as Error).message).toBe("RabbitMQ connect timed out")

            const created = await rabbit.createChannel()
            expect(created).toBe(channel as never)
            expect(attempts).toBe(2)
        })
    })

    describe("while the broker is down", () => {
        afterEach(() => {
            brokerDown = false
            setSystemTime()
            jest.restoreAllMocks()
        })

        test("repeated sends inside the backoff window do not dial, and dialing resumes after it", async () => {
            attempts = 0
            brokerDown = true
            spyOn(Math, "random").mockReturnValue(1)
            setSystemTime(new Date("2026-01-01T00:00:00Z"))
            const rabbit = new RabbitConnection({
                user: "u",
                password: "p",
                port: 5672,
                initialBackoffMs: 1_000,
                maxBackoffMs: 8_000
            })

            await rabbit.createChannel().catch(() => {})
            for (let i = 0; i < 50; i++) await rabbit.createChannel().catch(() => {})
            expect(attempts).toBe(1)

            setSystemTime(new Date("2026-01-01T00:00:01.001Z"))
            await rabbit.createChannel().catch(() => {})
            expect(attempts).toBe(2)

            setSystemTime(new Date("2026-01-01T00:00:02.000Z"))
            await rabbit.createChannel().catch(() => {})
            expect(attempts).toBe(2)
            setSystemTime(new Date("2026-01-01T00:00:03.002Z"))
            await rabbit.createChannel().catch(() => {})
            expect(attempts).toBe(3)
        })

        test("the wait between dials stops growing at the cap", async () => {
            attempts = 0
            brokerDown = true
            spyOn(Math, "random").mockReturnValue(1)
            const rabbit = new RabbitConnection({
                user: "u",
                password: "p",
                port: 5672,
                initialBackoffMs: 1_000,
                maxBackoffMs: 4_000
            })
            let now = Date.parse("2026-01-01T00:00:00Z")
            for (let i = 0; i < 8; i++) {
                setSystemTime(new Date(now))
                await rabbit.createChannel().catch(() => {})
                now += 4_001
            }

            expect(attempts).toBe(8)
        })

        test("the first connect after the broker returns succeeds and clears the backoff", async () => {
            attempts = 0
            brokerDown = true
            spyOn(Math, "random").mockReturnValue(1)
            setSystemTime(new Date("2026-01-01T00:00:00Z"))
            const rabbit = new RabbitConnection({ user: "u", password: "p", port: 5672 })
            await rabbit.createChannel().catch(() => {})

            brokerDown = false
            setSystemTime(new Date("2026-01-01T00:00:01.001Z"))

            expect(await rabbit.createChannel()).toBe(channel as never)
        })

        test("nothing dials after an intentional close", async () => {
            attempts = 0
            brokerDown = false
            hangFirst = false
            const rabbit = new RabbitConnection({ user: "u", password: "p", port: 5672 })
            await rabbit.createChannel()
            rabbit.$disconnect()
            const before = attempts

            const failure = await rabbit.createChannel().catch((e: Error) => e)

            expect((failure as Error).message).toBe("RabbitMQ connection closed")
            expect(attempts).toBe(before)
        })
    })
})
