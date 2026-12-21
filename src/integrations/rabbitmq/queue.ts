import { Logger } from "@/lib/utils/logging"
import amqp from "amqplib"
import { RabbitConnection } from "./connection"

const logger = new Logger("RABBITMQ")

type Primitive = string | number | bigint | boolean

export class RabbitQueue<T extends Primitive | Record<string, unknown>> {
    readonly queueName: string
    private channel: Promise<amqp.Channel> | null = null
    private conn: RabbitConnection

    constructor(args: { queueName: string; connection: RabbitConnection }) {
        this.queueName = args.queueName
        this.conn = args.connection
    }

    private getChannel(): Promise<amqp.Channel> {
        if (!this.channel) {
            const attempt = this.conn.createChannel().then(channel => {
                const reset = () => {
                    if (this.channel === attempt) this.channel = null
                }
                channel.on("close", reset)
                channel.on("error", reset)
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

    private async sendBuffer(buffer: Buffer, contentType: string) {
        try {
            const channel = await this.getChannel()

            return channel.sendToQueue(this.queueName, buffer, {
                contentType
            })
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
        const buffer = RabbitQueue.primitiveToBuffer(value)
        return this.sendBuffer(buffer, "text/plain")
    }

    /**
     * Send a JSON object
     */
    async sendJson(value: T extends Primitive ? never : T) {
        const buffer = Buffer.from(JSON.stringify(value))
        return this.sendBuffer(buffer, "application/json")
    }
}
