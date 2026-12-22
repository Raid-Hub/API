import { Logger } from "@/lib/utils/logging"
import amqp from "amqplib"
import { RabbitConnection } from "./connection"

const logger = new Logger("RABBITMQ")

type Primitive = string | number | bigint | boolean

export class RabbitQueue<T extends Primitive | Record<string, unknown>> {
    readonly queueName: string
    private channel: Promise<amqp.Channel> | null = null
    private conn: RabbitConnection
    private readonly dedupeWindowMs: number
    private recentlySent = new Map<string, number>()
    private inFlight = new Set<string>()

    private static readonly MAX_TRACKED_KEYS = 50_000

    constructor(args: {
        queueName: string
        connection: RabbitConnection
        /** Skip sending a primitive value already sent to this queue within the window. */
        dedupeWindowMs?: number
    }) {
        this.queueName = args.queueName
        this.conn = args.connection
        this.dedupeWindowMs = args.dedupeWindowMs ?? 0
    }

    private sentRecently(key: string): boolean {
        if (this.dedupeWindowMs <= 0) return false
        const sentAt = this.recentlySent.get(key)
        return sentAt !== undefined && Date.now() - sentAt < this.dedupeWindowMs
    }

    /** Only called after a successful send, so a failed send never suppresses a retry. */
    private markSent(key: string) {
        const now = Date.now()
        if (this.recentlySent.size >= RabbitQueue.MAX_TRACKED_KEYS) {
            for (const [k, t] of this.recentlySent) {
                if (now - t >= this.dedupeWindowMs) this.recentlySent.delete(k)
            }
            if (this.recentlySent.size >= RabbitQueue.MAX_TRACKED_KEYS) this.recentlySent.clear()
        }
        this.recentlySent.set(key, now)
    }

    private getChannel(): Promise<amqp.Channel> {
        if (!this.channel) {
            const attempt = this.conn.createChannel().then(async channel => {
                const reset = () => {
                    if (this.channel === attempt) this.channel = null
                }
                channel.on("close", reset)
                channel.on("error", reset)
                // sendToQueue to a queue the broker does not have is dropped silently.
                await channel.assertQueue(this.queueName, { durable: true })
                return channel
            })
            attempt.catch(() => {
                if (this.channel === attempt) this.channel = null
            })
            this.channel = attempt
        }
        return this.channel
    }

    private static primitiveToBuffer(value: Primitive): Buffer {
        switch (typeof value) {
            case "string":
                return Buffer.from(value)
            case "number":
            case "bigint":
                return Buffer.from(value.toString())
            case "boolean":
                return Buffer.from(value ? "true" : "false")
        }
    }

    /** A channel that closed after getChannel() cached it throws before writing, so one retry on a fresh channel cannot duplicate. */
    private async sendBuffer(buffer: Buffer, contentType: string) {
        try {
            try {
                const channel = await this.getChannel()
                return channel.sendToQueue(this.queueName, buffer, { contentType })
            } catch {
                this.channel = null
                const channel = await this.getChannel()
                return channel.sendToQueue(this.queueName, buffer, { contentType })
            }
        } catch (err) {
            logger.error(
                "RABBITMQ_SEND_FAILED",
                err instanceof Error ? err : new Error(String(err)),
                {
                    queue: this.queueName,
                    operation: "send_message"
                }
            )
        }
    }

    /**
     * Send a primitive value (string, number, bigint, boolean)
     */
    async send(value: Primitive & T) {
        const key = String(value)
        if (this.dedupeWindowMs > 0 && (this.sentRecently(key) || this.inFlight.has(key))) return

        this.inFlight.add(key)
        try {
            const sent = await this.sendBuffer(RabbitQueue.primitiveToBuffer(value), "text/plain")
            if (sent !== undefined && this.dedupeWindowMs > 0) this.markSent(key)
            return sent
        } finally {
            this.inFlight.delete(key)
        }
    }

    /**
     * Send a JSON object
     */
    async sendJson(value: T extends Primitive ? never : T) {
        const buffer = Buffer.from(JSON.stringify(value))
        return this.sendBuffer(buffer, "application/json")
    }
}
