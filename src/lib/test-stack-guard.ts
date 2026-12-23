import { Client } from "pg"

export type TestEnv = Record<string, string | undefined>

export type ServiceName = "postgres" | "clickhouse" | "rabbitmq" | "prometheus"

export type ServiceEndpoint = {
    service: ServiceName
    host: string
    ports: number[]
}

/** Resolves to the value of the throwaway marker the service reports, or null when it has none. */
export type MarkerReader = (endpoint: ServiceEndpoint, env: TestEnv) => Promise<string | null>

type ServiceSpec = {
    service: ServiceName
    endpoint: (env: TestEnv) => ServiceEndpoint
    disable: (env: TestEnv) => void
}

/**
 * Keeps the test process away from every shared backing service (Postgres, ClickHouse, RabbitMQ,
 * Prometheus). By default each one points at an unresolvable host. Opting in with
 * RAIDHUB_TEST_STACK=throwaway points tests at the addresses in the service environment variables,
 * but only after each service proves it was created for tests by reporting the throwaway marker
 * that scripts/test-stack.sh sets, and only on loopback with a port other than the dev defaults.
 */
export class TestStackGuard {
    static readonly OPT_IN_VARIABLE = "RAIDHUB_TEST_STACK"
    static readonly DISABLED_DOMAIN = "disabled-in-tests.invalid"
    static readonly MARKER_VALUE = "on"
    static readonly PROMETHEUS_MARKER_URL = "http://raidhub-throwaway.invalid/"

    private static readonly SHARED_DEV_PORTS = new Set([5432, 5433, 8123, 9000, 5672, 15672, 9090])
    private static readonly ADDRESS_VARIABLES = [
        "POSTGRES_HOST",
        "CLICKHOUSE_URL",
        "RABBITMQ_HOST",
        "PROMETHEUS_HOST"
    ]
    private static readonly LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"])

    private static readonly SPECS: ServiceSpec[] = [
        {
            service: "postgres",
            endpoint: env => ({
                service: "postgres",
                host: env.POSTGRES_HOST || "localhost",
                ports: [TestStackGuard.port(env.POSTGRES_PORT, "POSTGRES_PORT")]
            }),
            disable: env => {
                env.POSTGRES_HOST = `postgres-${TestStackGuard.DISABLED_DOMAIN}`
            }
        },
        {
            service: "clickhouse",
            endpoint: env => {
                if (!env.CLICKHOUSE_URL) {
                    throw new Error("CLICKHOUSE_URL must be set explicitly")
                }
                const url = new URL(env.CLICKHOUSE_URL)
                return {
                    service: "clickhouse",
                    host: url.hostname,
                    ports: [TestStackGuard.port(url.port, "CLICKHOUSE_URL port")]
                }
            },
            disable: env => {
                env.CLICKHOUSE_URL = `http://clickhouse-${TestStackGuard.DISABLED_DOMAIN}:8123`
            }
        },
        {
            service: "rabbitmq",
            endpoint: env => ({
                service: "rabbitmq",
                host: env.RABBITMQ_HOST || "localhost",
                ports: [
                    TestStackGuard.port(env.RABBITMQ_PORT, "RABBITMQ_PORT"),
                    TestStackGuard.port(env.RABBITMQ_MANAGEMENT_PORT, "RABBITMQ_MANAGEMENT_PORT")
                ]
            }),
            disable: env => {
                env.RABBITMQ_HOST = `rabbitmq-${TestStackGuard.DISABLED_DOMAIN}`
            }
        },
        {
            service: "prometheus",
            endpoint: env => ({
                service: "prometheus",
                host: env.PROMETHEUS_HOST || "localhost",
                ports: [TestStackGuard.port(env.PROMETHEUS_HTTP_PORT, "PROMETHEUS_HTTP_PORT")]
            }),
            disable: env => {
                env.PROMETHEUS_HOST = `prometheus-${TestStackGuard.DISABLED_DOMAIN}`
            }
        }
    ]

    constructor(
        private readonly env: TestEnv,
        private readonly readMarker: MarkerReader = TestStackGuard.readMarkerFromService
    ) {}

    async enforce(): Promise<void> {
        const requested = { ...this.env }
        // Bun still runs the tests after a preload throws, so every service stays disabled
        // unless all of them verify.
        for (const spec of TestStackGuard.SPECS) spec.disable(this.env)
        if (requested[TestStackGuard.OPT_IN_VARIABLE] !== "throwaway") return

        const endpoints = TestStackGuard.SPECS.map(spec => spec.endpoint(requested))
        for (const endpoint of endpoints) TestStackGuard.checkAddress(endpoint)
        await Promise.all(endpoints.map(endpoint => this.verifyMarker(endpoint, requested)))
        for (const key of TestStackGuard.ADDRESS_VARIABLES) {
            if (requested[key] === undefined) delete this.env[key]
            else this.env[key] = requested[key]
        }
    }

    private static label(endpoint: ServiceEndpoint): string {
        return `${endpoint.service} at ${endpoint.host}:${endpoint.ports.join(",")}`
    }

    private static checkAddress(endpoint: ServiceEndpoint): void {
        const label = TestStackGuard.label(endpoint)
        if (!TestStackGuard.LOOPBACK_HOSTS.has(endpoint.host)) {
            throw new Error(`Refusing to run tests against non-local ${label}.`)
        }
        for (const port of endpoint.ports) {
            if (TestStackGuard.SHARED_DEV_PORTS.has(port)) {
                throw new Error(`Refusing to run tests against ${label}: shared dev port ${port}.`)
            }
        }
    }

    private async verifyMarker(endpoint: ServiceEndpoint, env: TestEnv): Promise<void> {
        const label = TestStackGuard.label(endpoint)
        const marker = await this.readMarker(endpoint, env).catch((error: Error) => {
            throw new Error(`Refusing to run tests against ${label}: ${error.message}`)
        })
        if (marker !== TestStackGuard.MARKER_VALUE) {
            throw new Error(
                `Refusing to run tests against ${label}: it is not marked throwaway. Create it with scripts/test-stack.sh.`
            )
        }
    }

    private static port(value: string | undefined, name: string): number {
        const port = Number(value)
        if (!Number.isInteger(port) || port <= 0) {
            throw new Error(`Refusing to run tests without an explicit ${name}.`)
        }
        return port
    }

    private static async readMarkerFromService(
        endpoint: ServiceEndpoint,
        env: TestEnv
    ): Promise<string | null> {
        const base = `http://${endpoint.host}:${endpoint.ports[0]}`
        switch (endpoint.service) {
            case "postgres": {
                const client = new Client({
                    host: endpoint.host,
                    port: endpoint.ports[0],
                    user: env.POSTGRES_USER,
                    password: env.POSTGRES_PASSWORD,
                    database: "raidhub"
                })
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
            case "clickhouse": {
                const query = "SELECT 'on' FROM system.databases WHERE name = 'raidhub_throwaway'"
                const response = await fetch(`${base}/?query=${encodeURIComponent(query)}`)
                return (await response.text()).trim() || null
            }
            case "rabbitmq": {
                const credentials = btoa(
                    `${env.RABBIT_API_USER ?? "guest"}:${env.RABBIT_API_PASSWORD ?? "guest"}`
                )
                const response = await fetch(
                    `http://${endpoint.host}:${endpoint.ports[1]}/api/global-parameters/raidhub_throwaway`,
                    { headers: { Authorization: `Basic ${credentials}` } }
                )
                if (!response.ok) return null
                return ((await response.json()) as { value?: string }).value ?? null
            }
            case "prometheus": {
                const response = await fetch(`${base}/api/v1/status/flags`)
                const flags = (await response.json()) as { data?: Record<string, string> }
                return flags.data?.["web.external-url"] === TestStackGuard.PROMETHEUS_MARKER_URL
                    ? TestStackGuard.MARKER_VALUE
                    : null
            }
        }
    }
}
