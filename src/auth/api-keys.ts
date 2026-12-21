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
}

const KeySchema = z.object({
    description: z.string().optional(),
    key: z.string().min(1),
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
            const hash = hashKey(parsed.key)
            entries.set(hash, {
                client: { keyId: hash.slice(0, 12), description: parsed.description ?? null },
                matchesOrigin: ApiKeyStore.originMatcher(parsed, hash.slice(0, 12))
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
    (store: Promise<ApiKeyStore>): RequestHandler =>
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

export const verifyApiKey = createVerifyApiKey(loadKeyStoreFromFile())
