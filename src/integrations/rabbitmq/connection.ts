import { Logger } from "@/lib/utils/logging"
import amqp from "amqplib"

const logger = new Logger("RABBITMQ")

export class RabbitConnection {
    private user: string
    private password: string
    private host: string
    private port: number
    private conn: Promise<amqp.Connection> | null = null
    private readonly initialBackoffMs: number
    private readonly maxBackoffMs: number
    private failedConnects = 0
    private retryNotBefore = 0
    private closed = false

    constructor(args: {
        user: string
        password: string
        host?: string
        port: string | number
        initialBackoffMs?: number
        maxBackoffMs?: number
    }) {
        this.user = args.user
        this.password = args.password
        this.host = args.host ?? "localhost"
        this.port = parseInt(args.port.toString())
        this.initialBackoffMs = args.initialBackoffMs ?? 1_000
        this.maxBackoffMs = args.maxBackoffMs ?? 30_000
    }

    /** Exponential delay capped at maxBackoffMs, scaled to 50-100% so clients do not retry in lockstep. */
    private backoffDelayMs(failures: number): number {
        const exponential = Math.min(this.initialBackoffMs * 2 ** (failures - 1), this.maxBackoffMs)
        return exponential * (0.5 + 0.5 * Math.random())
    }

    private static readonly CONNECT_TIMEOUT_MS = 10_000

    /** A connect that never settles must not be cached, or every later send waits on it forever. */
    private open(): Promise<amqp.Connection> {
        return new Promise((resolve, reject) => {
            let timedOut = false
            const timer = setTimeout(() => {
                timedOut = true
                reject(new Error("RabbitMQ connect timed out"))
            }, RabbitConnection.CONNECT_TIMEOUT_MS)

            amqp.connect(
                `amqp://${this.user}:${this.password}@${this.host}:${this.port}?heartbeat=30`
            ).then(
                conn => {
                    clearTimeout(timer)
                    if (timedOut || this.closed) void conn.close().catch(() => {})
                    if (timedOut) return
                    if (this.closed) reject(new Error("RabbitMQ connection closed"))
                    else resolve(conn)
                },
                err => {
                    clearTimeout(timer)
                    if (!timedOut) reject(err)
                }
            )
        })
    }

    /**
     * Callers inside the backoff window after a failed connect are rejected without dialing, so a
     * broker outage costs one connect per window rather than one per publish.
     */
    private connect(): Promise<amqp.Connection> {
        if (this.closed) return Promise.reject(new Error("RabbitMQ connection closed"))
        if (!this.conn) {
            if (Date.now() < this.retryNotBefore) {
                return Promise.reject(
                    new Error("RabbitMQ unavailable, backing off before reconnect")
                )
            }
            const attempt = this.open().then(conn => {
                this.failedConnects = 0
                const reset = (event: "close" | "error") => () => {
                    if (this.conn !== attempt) return
                    this.conn = null
                    if (!this.closed) logger.warn("RABBITMQ_CONNECTION_LOST", null, { event })
                }
                conn.on("close", reset("close"))
                conn.on("error", reset("error"))
                return conn
            })
            attempt.catch(err => {
                if (this.conn === attempt) this.conn = null
                if (this.closed) return
                this.failedConnects++
                const delayMs = this.backoffDelayMs(this.failedConnects)
                this.retryNotBefore = Date.now() + delayMs
                logger.warn(
                    "RABBITMQ_CONNECT_FAILED",
                    err instanceof Error ? err : new Error(String(err)),
                    { failures: this.failedConnects, retryInMs: Math.round(delayMs) }
                )
            })
            this.conn = attempt
        }
        return this.conn
    }

    async createChannel() {
        const conn = await this.connect()
        return await conn.createChannel()
    }

    $disconnect() {
        this.closed = true
        this.conn?.then(conn => conn.close()).catch(() => {})
    }
}
