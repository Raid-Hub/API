import { Pool } from "pg"
import {
    createPool,
    executeQuery,
    PoolQueryExecutor,
    PoolQueryOptions,
    QueryOptions
} from "./shared"

export const readerMethods = (pool: Pool) => {
    const executor = new PoolQueryExecutor(pool)

    return {
        async queryRow<T>(sql: string, options: PoolQueryOptions = {}): Promise<T | null> {
            const rows = await executor.execute<T>(sql, "query_row", options)
            return rows[0] || null
        },

        async queryRows<T>(sql: string, options: PoolQueryOptions = {}): Promise<T[]> {
            return executor.execute<T>(sql, "query_rows", options)
        },

        async prepare(sql: string) {
            const client = await pool.connect()
            return {
                async execute<T>(options: QueryOptions = {}): Promise<T[]> {
                    return executeQuery<T>(client, sql, "prepared_statement", options)
                },
                async close() {
                    client.release()
                }
            }
        }
    }
}

export function createReader(config: {
    user?: string
    password?: string
    database?: string
    host?: string
    port?: number
    min?: number
    max?: number
    idleTimeoutMillis?: number
    connectionTimeoutMillis?: number
    statementTimeoutMillis?: number
}) {
    const pool = createPool({ name: "reader", ...config })

    return readerMethods(pool)
}
