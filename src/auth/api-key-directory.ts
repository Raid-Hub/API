import { pgReader } from "@/integrations/postgres"
import { Logger } from "@/lib/utils/logging"
import { ApiClient, ApiKeyStore, StoredKeyRow } from "./api-keys"

const logger = new Logger("API_KEY_DIRECTORY")

const ACTIVE_KEYS_SQL = `
    SELECT k.key_hash, k.origins, c.id::text AS consumer_id, c.name AS consumer_name,
           c.tier_id, t.scopes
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

    constructor(private readonly refreshMs = 30_000) {}

    async start() {
        await this.refresh()
        this.timer = setInterval(() => void this.refresh(), this.refreshMs)
        this.timer.unref()
    }

    stop() {
        if (this.timer) clearInterval(this.timer)
    }

    async refresh() {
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
        return this.store.authenticate(apiKey, origin)
    }
}
