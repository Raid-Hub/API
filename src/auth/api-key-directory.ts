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

/**
 * Keys held in Postgres, reloaded on an interval so a revoked or expired key stops working
 * within one refresh and without a restart. A failed refresh keeps the last good set.
 */
export class PostgresKeyDirectory {
    private store = ApiKeyStore.from([])
    private timer: ReturnType<typeof setInterval> | null = null
    private usedKeyIds = new Set<string>()

    constructor(private readonly refreshMs = 30_000) {}

    async start() {
        await this.refresh()
        this.timer = setInterval(() => void this.refresh(), this.refreshMs)
        this.timer.unref()
    }

    stop() {
        if (this.timer) clearInterval(this.timer)
    }

    /** Writes last_used_at for keys seen since the previous flush, one statement per refresh. */
    private async flushLastUsed() {
        if (this.usedKeyIds.size === 0) return
        const keyIds = [...this.usedKeyIds]
        this.usedKeyIds = new Set()
        try {
            await pgAdmin.queryRows(
                `UPDATE api_access.key SET last_used_at = NOW()
                 WHERE substring(encode(key_hash, 'hex') for 12) = ANY($1::text[])`,
                { params: [keyIds] }
            )
        } catch (err) {
            keyIds.forEach(id => this.usedKeyIds.add(id))
            logger.error(
                "API_KEY_LAST_USED_FLUSH_FAILED",
                err instanceof Error ? err : new Error(String(err)),
                { keys: keyIds.length }
            )
        }
    }

    async refresh() {
        await this.flushLastUsed()
        try {
            const rows = await pgReader.queryRows<StoredKeyRow>(ACTIVE_KEYS_SQL)
            this.store = ApiKeyStore.fromRows(rows)
        } catch (err) {
            logger.error(
                "API_KEY_REFRESH_FAILED",
                err instanceof Error ? err : new Error(String(err)),
                { action: "keeping_last_known_keys" }
            )
        }
    }

    authenticate(apiKey: string | undefined, origin: string | undefined): ApiClient | null {
        const client = this.store.authenticate(apiKey, origin)
        if (client) this.usedKeyIds.add(client.keyId)
        return client
    }
}
