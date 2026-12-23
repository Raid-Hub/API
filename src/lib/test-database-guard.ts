import { Client } from "pg"

export type TestEnv = Record<string, string | undefined>

export type TestDatabaseConnection = {
    host: string
    port: number
    user: string | undefined
    password: string | undefined
}

export type ThrowawayMarkerReader = (connection: TestDatabaseConnection) => Promise<string | null>

/**
 * Keeps the test process away from any Postgres that is not a throwaway one. By default Postgres
 * is unreachable (the host resolves nowhere). Opting in with RAIDHUB_TEST_DB=throwaway points
 * tests at the instance in POSTGRES_HOST/POSTGRES_PORT, but only after that database proves it
 * was created for tests by carrying the raidhub.throwaway=on database setting.
 */
export class TestDatabaseGuard {
    static readonly OPT_IN_VARIABLE = "RAIDHUB_TEST_DB"
    static readonly DISABLED_HOST = "postgres-disabled-in-tests.invalid"

    private static readonly SHARED_DEV_PORTS = new Set([5432, 5433])
    private static readonly LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"])

    constructor(
        private readonly env: TestEnv,
        private readonly readMarker: ThrowawayMarkerReader = TestDatabaseGuard.readMarkerFromServer
    ) {}

    async enforce(): Promise<void> {
        const requestedHost = this.env.POSTGRES_HOST || "localhost"
        // Bun still runs the tests after a preload throws, so the host stays disabled unless verification passes.
        this.env.POSTGRES_HOST = TestDatabaseGuard.DISABLED_HOST
        if (this.env[TestDatabaseGuard.OPT_IN_VARIABLE] !== "throwaway") return

        await this.verifyThrowaway(requestedHost)
        this.env.POSTGRES_HOST = requestedHost
    }

    private async verifyThrowaway(host: string): Promise<void> {
        const port = Number(this.env.POSTGRES_PORT)

        if (!TestDatabaseGuard.LOOPBACK_HOSTS.has(host)) {
            throw new Error(`Refusing to run Postgres tests against non-local host "${host}".`)
        }
        if (!Number.isInteger(port) || port <= 0) {
            throw new Error("Refusing to run Postgres tests without an explicit POSTGRES_PORT.")
        }
        if (TestDatabaseGuard.SHARED_DEV_PORTS.has(port)) {
            throw new Error(`Refusing to run Postgres tests against shared dev port ${port}.`)
        }

        const marker = await this.readMarker({
            host,
            port,
            user: this.env.POSTGRES_USER,
            password: this.env.POSTGRES_PASSWORD
        })
        if (marker !== "on") {
            throw new Error(
                `Refusing to run Postgres tests against ${host}:${port}: the raidhub database is not marked raidhub.throwaway=on. Create it with scripts/test-db.sh.`
            )
        }
    }

    private static async readMarkerFromServer(
        connection: TestDatabaseConnection
    ): Promise<string | null> {
        const client = new Client({ ...connection, database: "raidhub" })
        await client.connect()
        try {
            const result = await client.query<{ marker: string | null }>(
                "SELECT current_setting('raidhub.throwaway', true) AS marker"
            )
            return result.rows[0]?.marker ?? null
        } finally {
            await client.end()
        }
    }
}
