import { describe, expect, test } from "bun:test"

import { TestStackGuard, type MarkerReader, type TestEnv } from "./test-stack-guard"

const optedIn = (overrides: TestEnv = {}): TestEnv => ({
    RAIDHUB_TEST_STACK: "throwaway",
    POSTGRES_HOST: "127.0.0.1",
    POSTGRES_PORT: "55001",
    CLICKHOUSE_URL: "http://127.0.0.1:55002",
    RABBITMQ_HOST: "127.0.0.1",
    RABBITMQ_PORT: "55003",
    RABBITMQ_MANAGEMENT_PORT: "55004",
    PROMETHEUS_HOST: "127.0.0.1",
    PROMETHEUS_HTTP_PORT: "55005",
    ...overrides
})

const marked: MarkerReader = async () => "on"
const neverConnects: MarkerReader = async () => {
    throw new Error("the guard connected to a service it should have refused first")
}

const refusal = async (guard: TestStackGuard) =>
    ((await guard.enforce().catch((e: Error) => e)) as Error).message

const DISABLED = [
    ["POSTGRES_HOST", "postgres-disabled-in-tests.invalid"],
    ["CLICKHOUSE_URL", "http://clickhouse-disabled-in-tests.invalid:8123"],
    ["RABBITMQ_HOST", "rabbitmq-disabled-in-tests.invalid"],
    ["PROMETHEUS_HOST", "prometheus-disabled-in-tests.invalid"]
] as const

describe("TestStackGuard without the opt-in", () => {
    test("a dev .env pointing at the shared services is redirected to unresolvable hosts", async () => {
        const env: TestEnv = {
            POSTGRES_HOST: "localhost",
            POSTGRES_PORT: "5432",
            CLICKHOUSE_URL: "http://localhost:8123",
            RABBITMQ_HOST: "localhost",
            PROMETHEUS_HOST: "localhost"
        }

        await new TestStackGuard(env, neverConnects).enforce()

        for (const [key, value] of DISABLED) expect(env[key]).toBe(value)
    })
})

describe("TestStackGuard with the opt-in", () => {
    test.each([
        ["postgres", { POSTGRES_PORT: "5432" }],
        ["postgres", { POSTGRES_PORT: "5433" }],
        ["clickhouse", { CLICKHOUSE_URL: "http://127.0.0.1:8123" }],
        ["clickhouse", { CLICKHOUSE_URL: "http://127.0.0.1:9000" }],
        ["rabbitmq", { RABBITMQ_PORT: "5672" }],
        ["rabbitmq", { RABBITMQ_MANAGEMENT_PORT: "15672" }],
        ["prometheus", { PROMETHEUS_HTTP_PORT: "9090" }]
    ])("refuses the shared %s dev port %j before connecting", async (_service, overrides) => {
        const message = await refusal(new TestStackGuard(optedIn(overrides), neverConnects))

        expect(message).toMatch(/shared dev port/)
    })

    test.each([
        ["postgres", { POSTGRES_PORT: undefined }],
        ["clickhouse", { CLICKHOUSE_URL: "http://127.0.0.1" }],
        ["rabbitmq", { RABBITMQ_MANAGEMENT_PORT: undefined }],
        ["prometheus", { PROMETHEUS_HTTP_PORT: undefined }]
    ])("refuses a missing %s port instead of falling back to a default", async (_s, overrides) => {
        const message = await refusal(new TestStackGuard(optedIn(overrides), neverConnects))

        expect(message).toMatch(/explicit/)
    })

    test.each([
        ["postgres", { POSTGRES_HOST: "db.internal.example" }],
        ["clickhouse", { CLICKHOUSE_URL: "http://ch.internal.example:55002" }],
        ["rabbitmq", { RABBITMQ_HOST: "mq.internal.example" }],
        ["prometheus", { PROMETHEUS_HOST: "prom.internal.example" }]
    ])("refuses a remote %s host", async (_service, overrides) => {
        const message = await refusal(new TestStackGuard(optedIn(overrides), neverConnects))

        expect(message).toMatch(/non-local/)
    })

    test.each(["postgres", "clickhouse", "rabbitmq", "prometheus"])(
        "refuses when only %s is not marked throwaway, leaving every service unreachable",
        async service => {
            const env = optedIn()
            const reader: MarkerReader = async endpoint =>
                endpoint.service === service ? null : "on"

            const message = await refusal(new TestStackGuard(env, reader))

            expect(message).toMatch(new RegExp(`${service} at .* not marked throwaway`))
            for (const [key, value] of DISABLED) expect(env[key]).toBe(value)
        }
    )

    test("a service that cannot be reached for its marker is refused", async () => {
        const reader: MarkerReader = async () => {
            throw new Error("connect ECONNREFUSED")
        }

        const message = await refusal(new TestStackGuard(optedIn(), reader))

        expect(message).toMatch(/ECONNREFUSED/)
    })

    test("accepts a fully marked throwaway stack and restores the requested addresses", async () => {
        const env = optedIn()

        await new TestStackGuard(env, marked).enforce()

        expect(env.POSTGRES_HOST).toBe("127.0.0.1")
        expect(env.CLICKHOUSE_URL).toBe("http://127.0.0.1:55002")
        expect(env.RABBITMQ_HOST).toBe("127.0.0.1")
        expect(env.PROMETHEUS_HOST).toBe("127.0.0.1")
    })

    test("an unset host is restored as unset, not as the string undefined", async () => {
        const env = optedIn({ POSTGRES_HOST: undefined })

        await new TestStackGuard(env, marked).enforce()

        expect(env.POSTGRES_HOST).toBeUndefined()
    })
})
