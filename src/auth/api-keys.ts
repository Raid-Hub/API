import { Logger } from "@/lib/utils/logging"
import { ApiKeyError } from "@/schema/errors/ApiKeyError"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { file } from "bun"
import { createHash } from "crypto"
import { RequestHandler } from "express"
import { z } from "zod"

const logger = new Logger("API_KEYS_SERVICE")

export type ApiClient = {
    /** Stable, non-secret identifier derived from the key hash. Safe to log and label with. */
    keyId: string
    description: string | null
    /** Set for keys stored in Postgres; file keys have no consumer. */
    consumerId?: string
    tier?: string
    scopes?: readonly string[]
    /** Per-minute request budgets from the tier. Absent for file keys. */
    limits?: { requestsPerMinute: number; heavyRequestsPerMinute: number }
}

export type StoredKeyRow = {
    key_hash: Buffer
    origins: string[] | null
    consumer_id: string
    consumer_name: string
    tier_id: string
    scopes: string[]
    requests_per_minute: number
    heavy_requests_per_minute: number
}

const KeySchema = z.object({
    description: z.string().optional(),
    key: z.string(),
    /** Legacy: "*" or a regular expression tested against the Origin header. */
    origin: z.string().default("*"),
    /** Exact Origin values (scheme and host), e.g. "https://raidhub.io". Takes precedence over origin. */
    origins: z.array(z.string().min(1)).optional()
})

type KeyEntry = {
    client: ApiClient
    matchesOrigin: (origin: string | undefined) => boolean
}

const hashKey = (key: string) => createHash("sha256").update(key).digest("hex")

const normalizeOrigin = (origin: string) => origin.trim().replace(/\/+$/, "").toLowerCase()

export class ApiKeyStore {
    private constructor(private readonly entries: ReadonlyMap<string, KeyEntry>) {}

    static from(raw: unknown): ApiKeyStore {
        const entries = new Map<string, KeyEntry>()

        for (const parsed of z.array(KeySchema).parse(raw)) {
            // An empty key can never authenticate, and a placeholder entry must not stop startup.
            if (parsed.key === "") continue
            const hash = hashKey(parsed.key)
            entries.set(hash, {
                client: { keyId: hash.slice(0, 12), description: parsed.description ?? null },
                matchesOrigin: ApiKeyStore.originMatcher(parsed, hash.slice(0, 12))
            })
        }

        return new ApiKeyStore(entries)
    }

    static fromRows(rows: StoredKeyRow[]): ApiKeyStore {
        const entries = new Map<string, KeyEntry>()

        for (const row of rows) {
            const hash = row.key_hash.toString("hex")
            const allowed = row.origins && new Set(row.origins.map(normalizeOrigin))
            entries.set(hash, {
                client: {
                    keyId: hash.slice(0, 12),
                    description: row.consumer_name,
                    consumerId: row.consumer_id,
                    tier: row.tier_id,
                    scopes: row.scopes,
                    limits: {
                        requestsPerMinute: row.requests_per_minute,
                        heavyRequestsPerMinute: row.heavy_requests_per_minute
                    }
                },
                matchesOrigin: allowed
                    ? origin => !!origin && allowed.has(normalizeOrigin(origin))
                    : () => true
            })
        }

        return new ApiKeyStore(entries)
    }

    private static originMatcher(
        key: z.infer<typeof KeySchema>,
        keyId: string
    ): KeyEntry["matchesOrigin"] {
        if (key.origins) {
            const allowed = new Set(key.origins.map(normalizeOrigin))
            return origin => !!origin && allowed.has(normalizeOrigin(origin))
        }

        if (key.origin === "*") return () => true

        logger.warn("API_KEY_LEGACY_ORIGIN_REGEX", null, {
            key_id: keyId,
            action: "migrate_to_origins_list"
        })
        let regex: RegExp
        try {
            regex = new RegExp(key.origin)
        } catch {
            regex = new RegExp(`^${key.origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)
        }
        return origin => !!origin && regex.test(origin)
    }

    authenticate(apiKey: string | undefined, origin: string | undefined): ApiClient | null {
        if (!apiKey) return null
        const entry = this.entries.get(hashKey(apiKey))
        return entry && entry.matchesOrigin(origin) ? entry.client : null
    }
}

export interface KeyAuthenticator {
    authenticate(apiKey: string | undefined, origin: string | undefined): ApiClient | null
}

/** Tries each source in order, so Postgres keys and legacy file keys can both be live during migration. */
export class CompositeKeyAuthenticator implements KeyAuthenticator {
    constructor(private readonly sources: readonly KeyAuthenticator[]) {}

    authenticate(apiKey: string | undefined, origin: string | undefined): ApiClient | null {
        for (const source of this.sources) {
            const client = source.authenticate(apiKey, origin)
            if (client) return client
        }
        return null
    }
}

const loadKeyStoreFromFile = (): Promise<ApiKeyStore> =>
    file(process.env.API_KEYS_PATH ?? "./api-keys.json", { type: "application/json" })
        .json()
        .then(data => ApiKeyStore.from(data))
        .catch((err): ApiKeyStore => {
            const error = err instanceof Error ? err : new Error(String(err))
            if (process.env.PROD) {
                return logger.fatal("API_KEYS_LOAD_FAILED", error, { operation: "load_api_keys" })
            }
            logger.warn("API_KEYS_LOAD_FAILED", error, {
                operation: "load_api_keys",
                action: "using_empty_keys"
            })
            return ApiKeyStore.from([])
        })

export const createVerifyApiKey =
    (store: Promise<KeyAuthenticator>): RequestHandler =>
    async (req, res, next) => {
        if (!process.env.PROD) {
            res.set("Access-Control-Allow-Origin", "*")
            return next()
        }

        const apiKey = req.headers["x-api-key"]?.toString()
        const client = (await store).authenticate(apiKey, req.headers.origin)

        if (client) {
            req.apiClient = client
            res.set("Access-Control-Allow-Origin", (req.headers.origin || "*").toString())
            return next()
        }

        const err: ApiKeyError = {
            code: ErrorCode.ApiKeyError,
            minted: new Date(),
            success: false,
            error: {
                message: apiKey ? "Invalid API Key" : "Missing API Key",
                origin: req.headers.origin || null,
                apiKey: null
            }
        }
        res.status(401).send(err)
    }

/**
 * API_KEYS_SOURCE selects where keys come from: "file" (default), "postgres", or "both".
 * Postgres requires the api_access schema from the Services repo.
 */
const loadAuthenticator = async (): Promise<KeyAuthenticator> => {
    const source = process.env.API_KEYS_SOURCE ?? "file"
    if (!["file", "postgres", "both"].includes(source)) {
        logger.error("API_KEYS_SOURCE_INVALID", new Error(`Unknown API_KEYS_SOURCE "${source}"`), {
            action: "rejecting_all_keys"
        })
    }
    const sources: KeyAuthenticator[] = []

    if (source === "postgres" || source === "both") {
        const { PostgresKeyDirectory } = await import("./api-key-directory")
        const directory = new PostgresKeyDirectory()
        await directory.start()
        sources.push(directory)
    }
    if (source === "file" || source === "both") {
        sources.push(await loadKeyStoreFromFile())
    }

    return new CompositeKeyAuthenticator(sources)
}

export const verifyApiKey = createVerifyApiKey(loadAuthenticator())
