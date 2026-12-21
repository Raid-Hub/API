import { readerMethods } from "./reader"
import { createPool, executeQuery, QueryOptions } from "./shared"

export function createTransactional(config: {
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
    const pool = createPool({ name: "transactional", ...config })

    const queryMethods = readerMethods(pool)

    return {
        ...queryMethods,
        async transaction<T>(
            callback: (tx: {
                queryRow<T>(sql: string, options?: QueryOptions): Promise<T | null>
                queryRows<T>(sql: string, options?: QueryOptions): Promise<T[]>
                prepare(sql: string): Promise<{
                    execute<T>(options?: QueryOptions): Promise<T[]>
                    close(): Promise<void>
                }>
            }) => Promise<T>
        ): Promise<T> {
            const client = await pool.connect()
            const tx = {
                async queryRow<T>(sql: string, options: QueryOptions = {}): Promise<T | null> {
                    const rows = await executeQuery<T>(client, sql, "query_row", options)
                    return rows[0] || null
                },
                async queryRows<T>(sql: string, options: QueryOptions = {}): Promise<T[]> {
                    return executeQuery<T>(client, sql, "query_rows", options)
                },
                async prepare(sql: string) {
                    return {
                        async execute<T>(options: QueryOptions = {}): Promise<T[]> {
                            return executeQuery<T>(client, sql, "prepared_statement", options)
                        },
                        async close() {
                            // No-op in transaction, client released at end
                        }
                    }
                }
            }

            let brokenConnection: Error | undefined
            // A checked-out client that loses its connection emits 'error'; with no listener that
            // would be an uncaught exception.
            const onClientError = (err: Error) => {
                brokenConnection = err
            }
            client.on("error", onClientError)
            try {
                await client.query("BEGIN")
                const result = await callback(tx)
                await client.query("COMMIT")
                return result
            } catch (error) {
                // The server may have closed the session (for example on a timeout), so a failed
                // rollback must not replace the original error or return a dead client to the pool.
                const rolledBack = await client.query("ROLLBACK").then(
                    () => true,
                    () => false
                )
                if (!rolledBack)
                    brokenConnection = error instanceof Error ? error : new Error(String(error))
                throw error
            } finally {
                // Passing an error destroys the connection instead of returning it to the pool.
                client.off("error", onClientError)
                client.release(brokenConnection)
            }
        }
    }
}
