import amqp from "amqplib"

export class RabbitConnection {
    private user: string
    private password: string
    private port: number
    private conn: Promise<amqp.Connection> | null = null

    constructor(args: { user: string; password: string; port: string | number }) {
        this.user = args.user
        this.password = args.password
        this.port = parseInt(args.port.toString())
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
                `amqp://${this.user}:${this.password}@localhost:${this.port}?heartbeat=30`
            ).then(
                conn => {
                    clearTimeout(timer)
                    if (timedOut) void conn.close().catch(() => {})
                    else resolve(conn)
                },
                err => {
                    clearTimeout(timer)
                    if (!timedOut) reject(err)
                }
            )
        })
    }

    private connect(): Promise<amqp.Connection> {
        if (!this.conn) {
            const attempt = this.open().then(conn => {
                const reset = () => {
                    if (this.conn === attempt) this.conn = null
                }
                conn.on("close", reset)
                conn.on("error", reset)
                return conn
            })
            attempt.catch(() => {
                if (this.conn === attempt) this.conn = null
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
        this.conn?.then(conn => conn.close()).catch(() => {})
    }
}
