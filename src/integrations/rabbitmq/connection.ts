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

    private connect(): Promise<amqp.Connection> {
        if (!this.conn) {
            const attempt = amqp
                .connect(`amqp://${this.user}:${this.password}@localhost:${this.port}`)
                .then(conn => {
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
