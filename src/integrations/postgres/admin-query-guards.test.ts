import { describe, expect, test } from "bun:test"
import type { Pool } from "pg"
import { readerMethods } from "./reader"

/**
 * A pg Pool with no connection. The checked-out client reports a backend pid, and a query whose
 * SQL says SLOW stays pending until the pool receives pg_cancel_backend for that pid.
 */
const createFakePool = () => {
    const BACKEND_PID = 4242
    const clientStatements: string[] = []
    const cancelledPids: number[] = []
    let releaseSlow: (() => void) | undefined

    const client = {
        processID: BACKEND_PID,
        async query(sql: string) {
            clientStatements.push(sql)
            if (sql.includes("SLOW")) {
                await new Promise<void>(resolve => (releaseSlow = resolve))
                throw Object.assign(new Error("canceling statement due to user request"), {
                    code: "57014"
                })
            }
            return { rows: [{ ok: true }] }
        },
        release() {}
    }
    const pool = {
        connect: async () => client,
        async query(sql: string, params: number[]) {
            if (sql.includes("pg_cancel_backend")) {
                cancelledPids.push(params[0])
                releaseSlow?.()
            }
            return { rows: [] }
        }
    }

    return { reader: readerMethods(pool as unknown as Pool), clientStatements, cancelledPids }
}

describe("admin query guards", () => {
    test("a read-only query opens a READ ONLY transaction so Postgres rejects writes", async () => {
        const { reader, clientStatements } = createFakePool()

        await reader.queryRows("SELECT 1", { readOnly: true })

        expect(clientStatements[0]).toBe("BEGIN READ ONLY")
        expect(clientStatements.at(-1)).toBe("COMMIT")
    })

    test("a statement timeout is set inside the read-only transaction", async () => {
        const { reader, clientStatements } = createFakePool()

        await reader.queryRows("SELECT 1", { readOnly: true, timeoutMillis: 60000 })

        expect(clientStatements.slice(0, 2)).toEqual([
            "BEGIN READ ONLY",
            "SET LOCAL statement_timeout = 60000"
        ])
    })

    test("aborting the signal cancels the backend running the query", async () => {
        const { reader, cancelledPids } = createFakePool()
        const controller = new AbortController()

        const pending = reader.queryRows("SELECT SLOW", {
            readOnly: true,
            signal: controller.signal
        })
        await Bun.sleep(0)
        controller.abort()

        const error = await pending.catch((e: Error) => e)
        expect((error as Error).name).toBe("AbortError")
        expect(cancelledPids).toEqual([4242])
    })

    test("a query that finished before the abort is not cancelled", async () => {
        const { reader, cancelledPids } = createFakePool()
        const controller = new AbortController()

        await reader.queryRows("SELECT 1", { readOnly: true, signal: controller.signal })
        controller.abort()

        expect(cancelledPids).toEqual([])
    })
})
