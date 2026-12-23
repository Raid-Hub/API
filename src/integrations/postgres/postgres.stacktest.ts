import { describe, expect, test } from "bun:test"

import { pgAdmin, pgReader } from "@/integrations/postgres"
import { createReader } from "@/integrations/postgres/reader"

describe("postgres timestamptz normalization", () => {
    test("plain timestamptz columns hydrate as UTC dates", async () => {
        const row = await pgReader.queryRow<{ plain: Date }>("SELECT NOW() AS plain")

        expect(row).not.toBeNull()
        expect(row!.plain).toBeInstanceOf(Date)
        expect(row!.plain.toISOString().endsWith("Z")).toBe(true)
        expect(Math.abs(Date.now() - row!.plain.getTime())).toBeLessThan(500)
    })

    test("timestamptz embedded in jsonb returns UTC ISO 8601 strings", async () => {
        const row = await pgReader.queryRow<{ payload: { ts: string } }>(
            "SELECT jsonb_build_object('ts', NOW()) AS payload"
        )

        expect(row).not.toBeNull()
        expect(typeof row!.payload.ts).toBe("string")
        expect(row!.payload.ts).toMatch(
            /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|\+00:00)$/
        )
        expect(new Date(row!.payload.ts).toISOString().endsWith("Z")).toBe(true)
        expect(Math.abs(Date.now() - new Date(row!.payload.ts).getTime())).toBeLessThan(500)
    })
})

describe("statement timeout", () => {
    test("a query running past the configured budget is cancelled by Postgres", async () => {
        const pool = createReader({
            host: process.env.POSTGRES_HOST || "localhost",
            port: Number(process.env.POSTGRES_PORT || 5432),
            database: "raidhub",
            user: process.env.POSTGRES_USER,
            password: process.env.POSTGRES_PASSWORD,
            max: 1,
            idleTimeoutMillis: 1000,
            statementTimeoutMillis: 100
        })

        const error = await pool.queryRow("SELECT pg_sleep(5)").catch((e: Error) => e)

        expect(error).toBeInstanceOf(Error)
        expect((error as Error).message).toMatch(/statement timeout/)
    })
})

describe("transaction error handling", () => {
    test("the original error surfaces even when the server has already ended the session", async () => {
        const original = new Error("callback failed")

        const result = await pgAdmin
            .transaction(async tx => {
                await tx.queryRow("SELECT pg_terminate_backend(pg_backend_pid())").catch(() => null)
                throw original
            })
            .catch((e: Error) => e)

        expect(result).toBe(original)
        expect((await pgAdmin.queryRow<{ one: number }>("SELECT 1 AS one"))!.one).toBe(1)
    })
})
