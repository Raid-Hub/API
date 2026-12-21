import { pgAdmin, pgReader } from "@/integrations/postgres"
import { Logger } from "@/lib/utils/logging"
import { ApiClient, ApiKeyStore, StoredKeyRow } from "./api-keys"

const logger = new Logger("API_KEY_DIRECTORY")

const ACTIVE_KEYS_SQL = `
    SELECT k.key_hash, k.origins, c.id::text AS consumer_id, c.name AS consumer_name,
           c.tier_id, t.scopes, t.requests_per_minute, t.heavy_requests_per_minute
    FROM api_access.key k
    JOIN api_access.consumer c ON c.id = k.consumer_id
    JOIN api_access.tier t ON t.id = c.tier_id
    WHERE c.status = 'active'
      AND k.revoked_at IS NULL
      AND (k.expires_at IS NULL OR k.expires_at > NOW())`

type DirectoryOptions = {
    refreshMs?: number
    /** After this long without a successful refresh, stored keys stop authenticating. */
    maxStaleMs?: number
    loadRows?: () => Promise<StoredKeyRow[]>
    markUsed?: (keyHashes: Buffer[]) => Promise<void>
}

/**
 * Keys held in Postgres, reloaded on an interval so a revoked or expired key stops working
 * within one refresh and without a restart. A failed refresh keeps the last good set, but only
 * for maxStaleMs: past that the directory fails closed rather than honour keys it cannot confirm.
 */
export class PostgresKeyDirectory {
    private store = ApiKeyStore.from([])
    private hashesByKeyId = new Map<string, Buffer>()
    private timer: ReturnType<typeof setInterval> | null = null
    private usedKeyIds = new Set<string>()
    private refreshing: Promise<void> | null = null
    private lastGoodAt = 0

    private readonly refreshMs: number
    private readonly maxStaleMs: number
    private readonly loadRows: () => Promise<StoredKeyRow[]>
    private readonly markUsed: (keyHashes: Buffer[]) => Promise<void>

    constructor(options: DirectoryOptions = {}) {
        this.refreshMs = options.refreshMs ?? 30_000
        this.maxStaleMs = options.maxStaleMs ?? 5 * 60_000
        this.loadRows =
            options.loadRows ?? (() => pgReader.queryRows<StoredKeyRow>(ACTIVE_KEYS_SQL))
        this.markUsed =
            options.markUsed ??
            (async keyHashes => {
                await pgAdmin.queryRows(
                    `UPDATE api_access.key SET last_used_at = NOW() WHERE key_hash = ANY($1::bytea[])`,
                    { params: [keyHashes] }
                )
            })
    }

    async start() {
        await this.refresh()
        this.timer = setInterval(() => void this.refresh(), this.refreshMs)
        this.timer.unref()
    }

    stop() {
        if (this.timer) clearInterval(this.timer)
    }

    /** Overlapping refreshes share one run, so an older result can never replace a newer one. */
    refresh(): Promise<void> {
        this.refreshing ??= this.runRefresh().finally(() => {
            this.refreshing = null
        })
        return this.refreshing
    }

    private async runRefresh() {
        await this.flushLastUsed()
        try {
            const rows = await this.loadRows()
            this.store = ApiKeyStore.fromRows(rows)
            this.hashesByKeyId = new Map(
                rows.map(row => [row.key_hash.toString("hex").slice(0, 12), row.key_hash])
            )
            this.lastGoodAt = Date.now()
        } catch (err) {
            logger.error(
                "API_KEY_REFRESH_FAILED",
                err instanceof Error ? err : new Error(String(err)),
                { action: "keeping_last_known_keys" }
            )
        }
    }

    /** Writes last_used_at for keys seen since the previous flush, one statement per refresh. */
    private async flushLastUsed() {
        if (this.usedKeyIds.size === 0) return
        const keyIds = [...this.usedKeyIds]
        this.usedKeyIds = new Set()
        const hashes = keyIds.flatMap(id => this.hashesByKeyId.get(id) ?? [])
        try {
            if (hashes.length > 0) await this.markUsed(hashes)
        } catch (err) {
            keyIds.forEach(id => this.usedKeyIds.add(id))
            logger.error(
                "API_KEY_LAST_USED_FLUSH_FAILED",
                err instanceof Error ? err : new Error(String(err)),
                { keys: keyIds.length }
            )
        }
    }

    authenticate(apiKey: string | undefined, origin: string | undefined): ApiClient | null {
        if (Date.now() - this.lastGoodAt > this.maxStaleMs) return null
        const client = this.store.authenticate(apiKey, origin)
        if (client) this.usedKeyIds.add(client.keyId)
        return client
    }
}
