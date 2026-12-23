import { describe, expect, test } from "bun:test"

import { TestDatabaseGuard, type TestEnv } from "./test-database-guard"

const optedIn = (overrides: TestEnv = {}): TestEnv => ({
    RAIDHUB_TEST_DB: "throwaway",
    POSTGRES_HOST: "127.0.0.1",
    POSTGRES_PORT: "55191",
    ...overrides
})

const neverConnects = async () => {
    throw new Error("the guard connected to a database it should have refused first")
}

describe("TestDatabaseGuard without the opt-in", () => {
    test("a dev .env pointing at the shared database is redirected to an unresolvable host", async () => {
        const env: TestEnv = { POSTGRES_HOST: "localhost", POSTGRES_PORT: "5432" }

        await new TestDatabaseGuard(env, neverConnects).enforce()

        expect(env.POSTGRES_HOST).toBe(TestDatabaseGuard.DISABLED_HOST)
    })
})

describe("TestDatabaseGuard with the opt-in", () => {
    test.each([5432, 5433])("refuses the shared dev port %d before connecting", async port => {
        const guard = new TestDatabaseGuard(optedIn({ POSTGRES_PORT: String(port) }), neverConnects)

        const error = await guard.enforce().catch((e: Error) => e)

        expect((error as Error).message).toMatch(/shared dev port/)
    })

    test("refuses a missing port instead of falling back to 5432", async () => {
        const guard = new TestDatabaseGuard(optedIn({ POSTGRES_PORT: undefined }), neverConnects)

        const error = await guard.enforce().catch((e: Error) => e)

        expect((error as Error).message).toMatch(/explicit POSTGRES_PORT/)
    })

    test("a refusal leaves Postgres unreachable for tests Bun runs anyway", async () => {
        const env = optedIn()

        await new TestDatabaseGuard(env, async () => null).enforce().catch(() => undefined)

        expect(env.POSTGRES_HOST).toBe(TestDatabaseGuard.DISABLED_HOST)
    })

    test("refuses a remote host", async () => {
        const guard = new TestDatabaseGuard(
            optedIn({ POSTGRES_HOST: "db.internal.example" }),
            neverConnects
        )

        const error = await guard.enforce().catch((e: Error) => e)

        expect((error as Error).message).toMatch(/non-local host/)
    })

    test("refuses a database that is not marked throwaway", async () => {
        const guard = new TestDatabaseGuard(optedIn(), async () => null)

        const error = await guard.enforce().catch((e: Error) => e)

        expect((error as Error).message).toMatch(/not marked raidhub.throwaway=on/)
    })

    test("accepts a marked throwaway database and leaves its address alone", async () => {
        const env = optedIn()

        await new TestDatabaseGuard(env, async () => "on").enforce()

        expect(env.POSTGRES_HOST).toBe("127.0.0.1")
        expect(env.POSTGRES_PORT).toBe("55191")
    })
})
