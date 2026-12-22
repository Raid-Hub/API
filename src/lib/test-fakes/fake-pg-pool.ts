import type { Pool } from "pg"

type FakeRelation = { rows: Record<string, unknown>[] }

/**
 * A pg Pool stand-in with no connection: it knows only the relations it is given, answers any
 * query that reads one of them with its rows, and fails the way Postgres does (42P01) for a
 * query that reads a relation it does not have.
 */
export const createFakePgPool = (relations: Record<string, FakeRelation>) => {
    const queries: string[] = []

    const pool = {
        async query(sql: string) {
            queries.push(sql)
            const read = /\bFROM\s+([a-z_]+)/i.exec(sql)?.[1]
            if (read === undefined || !(read in relations)) {
                throw Object.assign(new Error(`relation "${read}" does not exist`), {
                    code: "42P01"
                })
            }
            return { rows: relations[read].rows }
        }
    }

    return { pool: pool as unknown as Pool, queries }
}
