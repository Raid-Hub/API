import { afterEach, describe, expect, mock, setSystemTime, test } from "bun:test"
import { RabbitQueue } from "./queue"

const sendToQueue = mock(() => true)
const assertQueue = mock(async () => ({}))
const channel = { on: () => channel, sendToQueue, assertQueue }
const connection = { createChannel: async () => channel } as never

afterEach(() => {
    sendToQueue.mockClear()
    assertQueue.mockClear()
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

    test("a failed send does not suppress the retry", async () => {
        sendToQueue.mockImplementationOnce(() => {
            throw new Error("channel closed")
        })
        const queue = new RabbitQueue<bigint>({
            queueName: "q",
            connection,
            dedupeWindowMs: 60_000
        })

        await queue.send(7n)
        await queue.send(7n)

        expect(sendToQueue).toHaveBeenCalledTimes(2)
    })

    test("identical sends in flight at once are sent once", async () => {
        const queue = new RabbitQueue<bigint>({
            queueName: "q",
            connection,
            dedupeWindowMs: 60_000
        })

        await Promise.all([queue.send(9n), queue.send(9n), queue.send(9n)])

        expect(sendToQueue).toHaveBeenCalledTimes(1)
    })
})

describe("RabbitQueue after the broker drops the channel", () => {
    function droppableChannel() {
        const handlers: Record<string, () => void> = {}
        const ch = {
            on: (event: string, handler: () => void) => {
                handlers[event] = handler
                return ch
            },
            sendToQueue: mock(() => true),
            assertQueue: mock(async () => ({}))
        }
        return { ch, handlers }
    }

    test("the queue is declared again on the replacement channel, so the next message is not dropped by a broker that lost it", async () => {
        const first = droppableChannel()
        const second = droppableChannel()
        const channels = [first.ch, second.ch]
        const queue = new RabbitQueue<bigint>({
            queueName: "q",
            connection: { createChannel: async () => channels.shift() } as never
        })

        await queue.send(1n)
        first.handlers.close()
        await queue.send(2n)

        expect(first.ch.assertQueue).toHaveBeenCalledWith("q", { durable: true })
        expect(second.ch.assertQueue).toHaveBeenCalledWith("q", { durable: true })
        expect(second.ch.sendToQueue).toHaveBeenCalledTimes(1)
    })

    test("a send that hits a channel closed before its close event arrives is delivered on a fresh channel", async () => {
        const first = droppableChannel()
        const second = droppableChannel()
        const channels = [first.ch, second.ch]
        const queue = new RabbitQueue<bigint>({
            queueName: "q",
            connection: { createChannel: async () => channels.shift() } as never
        })
        await queue.send(1n)
        first.ch.sendToQueue.mockImplementationOnce(() => {
            throw new Error("Channel closed")
        })

        await queue.send(2n)

        expect(second.ch.sendToQueue).toHaveBeenCalledTimes(1)
    })

    test("concurrent sends on a new channel declare the queue once", async () => {
        const { ch } = droppableChannel()
        const queue = new RabbitQueue<bigint>({
            queueName: "q",
            connection: { createChannel: async () => ch } as never
        })

        await Promise.all([queue.send(1n), queue.send(2n), queue.send(3n)])

        expect(ch.assertQueue).toHaveBeenCalledTimes(1)
        expect(ch.sendToQueue).toHaveBeenCalledTimes(3)
    })

    test("a failed queue declaration does not leave a half-ready channel cached", async () => {
        const bad = droppableChannel()
        bad.ch.assertQueue.mockRejectedValueOnce(new Error("PRECONDITION_FAILED"))
        const good = droppableChannel()
        const channels = [bad.ch, good.ch]
        const queue = new RabbitQueue<bigint>({
            queueName: "q",
            connection: { createChannel: async () => channels.shift() } as never
        })

        await queue.send(1n)

        expect(bad.ch.sendToQueue).not.toHaveBeenCalled()
        expect(good.ch.sendToQueue).toHaveBeenCalledTimes(1)
    })
})
