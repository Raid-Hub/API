import { afterEach, describe, expect, mock, setSystemTime, test } from "bun:test"
import { RabbitQueue } from "./queue"

const sendToQueue = mock(() => true)
const channel = { on: () => channel, sendToQueue }
const connection = { createChannel: async () => channel } as never

afterEach(() => {
    sendToQueue.mockClear()
    setSystemTime()
})

describe("RabbitQueue dedupe", () => {
    test("a value is sent once per window and again after it lapses", async () => {
        setSystemTime(new Date("2026-01-01T00:00:00Z"))
        const queue = new RabbitQueue<bigint>({
            queueName: "q",
            connection,
            dedupeWindowMs: 60_000
        })

        await queue.send(1n)
        await queue.send(1n)
        await queue.send(2n)
        expect(sendToQueue).toHaveBeenCalledTimes(2)

        setSystemTime(new Date("2026-01-01T00:01:01Z"))
        await queue.send(1n)
        expect(sendToQueue).toHaveBeenCalledTimes(3)
    })

    test("without a window every value is sent", async () => {
        const queue = new RabbitQueue<bigint>({ queueName: "q", connection })

        await queue.send(1n)
        await queue.send(1n)

        expect(sendToQueue).toHaveBeenCalledTimes(2)
    })
})
