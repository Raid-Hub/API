import { postgresConnectionsGauge } from "@/integrations/prometheus/metrics"
import { Logger } from "@/lib/utils/logging"
import { Pool, PoolClient, QueryConfig } from "pg"
import { TransformerTree, parseRowsWithTransformers } from "./transformer"

const logger = new Logger("POSTGRES")

export const TABLE_SCHEMAS = [
    "core",
    "definitions",
    "clan",
    "flagging",
    "leaderboard",
    "extended",
    "raw"
]

export type QueryParams = unknown[]

export type QueryOptions = {
    params?: QueryParams
    /** Use the extended protocol, which rejects a string holding more than one statement. */
    singleStatement?: boolean
    transformers?: TransformerTree
}

/** A query run straight from the pool may carry its own statement timeout budget. */
export type PoolQueryOptions = QueryOptions & {
    timeoutMillis?: number
    /** Run inside a READ ONLY transaction so the server rejects any write. */
    readOnly?: boolean
    /** Cancels the running statement on the server when aborted. */
    signal?: AbortSignal
}

export class QueryTimeoutError extends Error {
    constructor(
        readonly operation: string,
        options: { cause: unknown }
    ) {
        super(`Query ${operation} exceeded its statement timeout`, options)
        this.name = "QueryTimeoutError"
    }
}

const QUERY_CANCELED = "57014"

export class PoolQueryExecutor {
    constructor(private readonly pool: Pool) {}

    async execute<T>(sql: string, operation: string, options: PoolQueryOptions): Promise<T[]> {
        const { timeoutMillis, readOnly, signal, ...queryOptions } = options
        if (timeoutMillis === undefined && !readOnly && !signal) {
            return executeQuery<T>(this.pool, sql, operation, queryOptions)
        }

        const client = await this.pool.connect()
        let discard: Error | undefined
        try {
            await client.query(readOnly ? "BEGIN READ ONLY" : "BEGIN")
            if (timeoutMillis !== undefined) {
                await client.query(`SET LOCAL statement_timeout = ${Math.trunc(timeoutMillis)}`)
            }
            const rows = await this.executeCancellable<T>(
                client,
                sql,
                operation,
                queryOptions,
                signal
            )
            await client.query("COMMIT")
            return rows
        } catch (error) {
            const rolledBack = await client.query("ROLLBACK").then(
                () => true,
                () => false
            )
            if (!rolledBack) discard = error instanceof Error ? error : new Error(String(error))
            throw error
        } finally {
            client.release(discard)
        }
    }

    private async executeCancellable<T>(
        client: PoolClient,
        sql: string,
        operation: string,
        options: QueryOptions,
        signal: AbortSignal | undefined
    ): Promise<T[]> {
        if (!signal) return executeQuery<T>(client, sql, operation, options)
        signal.throwIfAborted()

        // The cancel request runs on another pooled connection because this one is busy.
        const cancel = () => {
            const pid = (client as PoolClient & { processID: number }).processID
            this.pool.query("SELECT pg_cancel_backend($1)", [pid]).catch(err => {
                logger.warn(
                    "QUERY_CANCEL_FAILED",
                    err instanceof Error ? err : new Error(String(err)),
                    {
                        operation
                    }
                )
            })
        }
        signal.addEventListener("abort", cancel, { once: true })
        try {
            return await executeQuery<T>(client, sql, operation, options)
        } catch (error) {
            if (signal.aborted) throw signal.reason
            throw error
        } finally {
            signal.removeEventListener("abort", cancel)
        }
    }
}

export async function executeQuery<T>(
    client: Pool | PoolClient,
    sql: string,
    operation: string = "query",
    options: QueryOptions = {}
): Promise<T[]> {
    const startTime = Date.now()
    try {
        const result = options.singleStatement
            ? await client.query({
                  text: sql,
                  values: options.params,
                  queryMode: "extended"
              } as QueryConfig)
            : options.params
              ? await client.query(sql, options.params)
              : await client.query(sql)
        const executeTime = Date.now() - startTime

        logger.debug("QUERY_EXECUTED", {
            duration: `${executeTime}ms`,
            operation,
            sql: sql.substring(0, 200)
        })

        return parseRowsWithTransformers(result.rows, options.transformers) as T[]
    } catch (error) {
        const executeTime = Date.now() - startTime
        const err = error instanceof Error ? error : new Error(String(error))
        logger.warn("QUERY_ERROR", err, {
            duration: `${executeTime}ms`,
            operation,
            sql: sql.substring(0, 200)
        })
        if ((error as { code?: unknown })?.code === QUERY_CANCELED) {
            throw new QueryTimeoutError(operation, { cause: error })
        }
        throw error
    }
}

export function createPool(config: {
    name: string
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
}): Pool {
    const pool = new Pool({
        user: config.user,
        password: config.password,
        database: config.database,
        host: config.host || "localhost",
        port: config.port || 5432,
        min: config.min ?? 0,
        max: config.max ?? 10,
        idleTimeoutMillis: config.idleTimeoutMillis ?? 30000,
        connectionTimeoutMillis: config.connectionTimeoutMillis ?? 10000,
        statement_timeout: config.statementTimeoutMillis,
        idle_in_transaction_session_timeout: config.statementTimeoutMillis,
        allowExitOnIdle: false,
        options: `-c search_path=${TABLE_SCHEMAS.join(",")} -c timezone=UTC`
    })

    const metricsInterval = setInterval(() => {
        const total = pool.totalCount
        const idle = pool.idleCount
        const waiting = pool.waitingCount

        postgresConnectionsGauge.set({ connection_state: "total", pool_name: config.name }, total)
        postgresConnectionsGauge.set({ connection_state: "idle", pool_name: config.name }, idle)
        postgresConnectionsGauge.set(
            { connection_state: "acquired", pool_name: config.name },
            total - idle
        )
        postgresConnectionsGauge.set(
            { connection_state: "waiting", pool_name: config.name },
            waiting
        )
    }, 5000)

    pool.on("error", err => {
        logger.error("POOL_ERROR", err, { pool: config.name })
    })

    process.on("beforeExit", () => {
        clearInterval(metricsInterval)
        pool.end().catch(err => {
            logger.error(
                "POOL_CLEANUP_ERROR",
                err instanceof Error ? err : new Error(String(err)),
                {}
            )
        })
    })

    return pool
}
