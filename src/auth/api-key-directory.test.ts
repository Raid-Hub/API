import { pgAdmin, pgReader } from "@/integrations/postgres"
import { afterAll, afterEach, describe, expect, setSystemTime, test } from "bun:test"
import { createHash } from "crypto"
import { PostgresKeyDirectory } from "./api-key-directory"
import type { StoredKeyRow } from "./api-keys"
import { ApiKeyStore, CompositeKeyAuthenticator } from "./api-keys"

const sha = (key: string) => createHash("sha256").update(key).digest()

describe("ApiKeyStore.fromRows", () => {
    const store = ApiKeyStore.fromRows([
        {
            key_hash: sha("tp-key"),
            origins: ["https://app.example"],
            consumer_id: "7",
            consumer_name: "Example app",
            tier_id: "public",
            scopes: ["public:read"],
            requests_per_minute: 300,
            heavy_requests_per_minute: 30
        },
        {
            key_hash: sha("srv-key"),
            origins: null,
            consumer_id: "8",
            consumer_name: "Server",
            tier_id: "bot",
            scopes: ["public:read", "heavy:read"],
            requests_per_minute: 300,
            heavy_requests_per_minute: 30
        }
    ])

    test("a stored key resolves to its consumer, tier and scopes", () => {
        expect(store.authenticate("tp-key", "https://app.example")).toMatchObject({
            consumerId: "7",
            tier: "public",
            scopes: ["public:read"],
            limits: { requestsPerMinute: 300, heavyRequestsPerMinute: 30 }
        })
    })

    test("a stored key with origins rejects other origins and a missing Origin", () => {
        expect(store.authenticate("tp-key", "https://other.example")).toBeNull()
        expect(store.authenticate("tp-key", undefined)).toBeNull()
    })

    test("a stored key with no origins works from any caller", () => {
        expect(store.authenticate("srv-key", undefined)).not.toBeNull()
    })
})

describe("CompositeKeyAuthenticator", () => {
    test("a key is accepted if any source knows it, so file and Postgres keys can coexist", () => {
        const file = ApiKeyStore.from([{ key: "legacy", origin: "*" }])
        const pg = ApiKeyStore.fromRows([
            {
                key_hash: sha("new"),
                origins: null,
                consumer_id: "1",
                consumer_name: "n",
                tier_id: "public",
                scopes: [],
                requests_per_minute: 300,
                heavy_requests_per_minute: 30
            }
        ])
        const both = new CompositeKeyAuthenticator([pg, file])

        expect(both.authenticate("legacy", undefined)).not.toBeNull()
        expect(both.authenticate("new", undefined)).not.toBeNull()
        expect(both.authenticate("unknown", undefined)).toBeNull()
    })
})

const rowFor = (key: string): StoredKeyRow => ({
    key_hash: sha(key),
    origins: null,
    consumer_id: "1",
    consumer_name: "n",
    tier_id: "public",
    scopes: ["public:read"],
    requests_per_minute: 300,
    heavy_requests_per_minute: 30
})

describe("PostgresKeyDirectory without a database", () => {
    afterEach(() => setSystemTime())

    test("past the staleness bound the directory fails closed instead of honouring unconfirmed keys", async () => {
        setSystemTime(new Date("2026-01-01T00:00:00Z"))
        let failing = false
        const directory = new PostgresKeyDirectory({
            maxStaleMs: 60_000,
            loadRows: async () => {
                if (failing) throw new Error("db down")
                return [rowFor("k1")]
            }
        })
        await directory.refresh()
        expect(directory.authenticate("k1", undefined)).not.toBeNull()

        failing = true
        setSystemTime(new Date("2026-01-01T00:00:30Z"))
        await directory.refresh()
        expect(directory.authenticate("k1", undefined)).not.toBeNull()

        setSystemTime(new Date("2026-01-01T00:02:00Z"))
        await directory.refresh()
        expect(directory.authenticate("k1", undefined)).toBeNull()
    })

    test("overlapping refreshes share one load so a slow older result cannot revive a revoked key", async () => {
        let loads = 0
        let release: (rows: StoredKeyRow[]) => void = () => {}
        const pending = new Promise<StoredKeyRow[]>(resolve => {
            release = resolve
        })
        const directory = new PostgresKeyDirectory({
            loadRows: () => {
                loads++
                return pending
            }
        })

        const first = directory.refresh()
        const second = directory.refresh()
        release([rowFor("k1")])
        await Promise.all([first, second])

        expect(loads).toBe(1)
    })

    test("last-used is flushed by full key hash for keys that authenticated", async () => {
        const flushed: Buffer[][] = []
        const directory = new PostgresKeyDirectory({
            loadRows: async () => [rowFor("used"), rowFor("unused")],
            markUsed: async hashes => void flushed.push(hashes)
        })
        await directory.refresh()
        directory.authenticate("used", undefined)

        await directory.refresh()

        expect(flushed).toHaveLength(1)
        expect(flushed[0].map(h => h.toString("hex"))).toEqual([sha("used").toString("hex")])
    })
})

// Skipped only until the Services pin includes the api_access migration; remove then.
const schemaPresent = await pgReader
    .queryRow<{ present: boolean }>("SELECT to_regclass('api_access.key') IS NOT NULL AS present")
    .then(row => row?.present ?? false)
    .catch(() => false)

describe.skipIf(!schemaPresent)("PostgresKeyDirectory", () => {
    const keyValue = `it-${crypto.randomUUID()}`
    let consumerId: string | null = null

    afterAll(async () => {
        if (consumerId)
            await pgAdmin.queryRow("DELETE FROM api_access.consumer WHERE id = $1", {
                params: [consumerId]
            })
    })

    test("a key stops working after it is revoked and the directory refreshes", async () => {
        const consumer = await pgAdmin.queryRow<{ id: string }>(
            `INSERT INTO api_access.consumer (name, kind, tier_id)
             VALUES ('directory-test', 'third_party', 'public') RETURNING id::text AS id`
        )
        consumerId = consumer!.id
        await pgAdmin.queryRow(
            `INSERT INTO api_access.key (consumer_id, key_hash, key_prefix)
             VALUES ($1, $2, 'it-')`,
            { params: [consumerId, sha(keyValue)] }
        )
        const directory = new PostgresKeyDirectory()

        await directory.refresh()
        expect(directory.authenticate(keyValue, undefined)).toMatchObject({
            consumerId,
            tier: "public",
            scopes: ["public:read"],
            limits: { requestsPerMinute: 300, heavyRequestsPerMinute: 30 }
        })

        await pgAdmin.queryRow(
            "UPDATE api_access.key SET revoked_at = NOW() WHERE consumer_id = $1",
            {
                params: [consumerId]
            }
        )
        await directory.refresh()

        expect(directory.authenticate(keyValue, undefined)).toBeNull()
    })

    test("a suspended consumer's keys are rejected", async () => {
        await pgAdmin.queryRow(
            "UPDATE api_access.key SET revoked_at = NULL WHERE consumer_id = $1",
            { params: [consumerId] }
        )
        await pgAdmin.queryRow(
            "UPDATE api_access.consumer SET status = 'suspended' WHERE id = $1",
            {
                params: [consumerId]
            }
        )
        const directory = new PostgresKeyDirectory()

        await directory.refresh()

        expect(directory.authenticate(keyValue, undefined)).toBeNull()
    })

    test("keys seen since the last refresh get last_used_at written", async () => {
        await pgAdmin.queryRow("UPDATE api_access.consumer SET status = 'active' WHERE id = $1", {
            params: [consumerId]
        })
        await pgAdmin.queryRow(
            "UPDATE api_access.key SET last_used_at = NULL WHERE consumer_id = $1",
            {
                params: [consumerId]
            }
        )
        const directory = new PostgresKeyDirectory()
        await directory.refresh()
        expect(directory.authenticate(keyValue, undefined)).not.toBeNull()

        await directory.refresh()

        const row = await pgReader.queryRow<{ last_used_at: Date | null }>(
            "SELECT last_used_at FROM api_access.key WHERE consumer_id = $1",
            { params: [consumerId] }
        )
        expect(row!.last_used_at).toBeInstanceOf(Date)
    })
})
