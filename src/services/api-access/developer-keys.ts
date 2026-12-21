import { pgAdmin } from "@/integrations/postgres"
import { createHash, randomBytes } from "crypto"

export const MAX_ACTIVE_KEYS_PER_OWNER = 3

export type DeveloperKey = {
    id: string
    prefix: string
    createdAt: Date
    lastUsedAt: Date | null
    revokedAt: Date | null
}

export type IssuedKey = DeveloperKey & { key: string }

export class DeveloperKeysService {
    static generateKey(): string {
        return `rh_${randomBytes(32).toString("base64url")}`
    }

    static hash(key: string): Buffer {
        return createHash("sha256").update(key).digest()
    }

    async list(ownerMembershipId: string): Promise<DeveloperKey[]> {
        return pgAdmin.queryRows<DeveloperKey>(
            `SELECT k.id::text AS "id", k.key_prefix AS "prefix", k.created_at AS "createdAt",
                    k.last_used_at AS "lastUsedAt", k.revoked_at AS "revokedAt"
             FROM api_access.key k
             JOIN api_access.consumer c ON c.id = k.consumer_id
             WHERE c.owner_membership_id = $1::bigint
             ORDER BY k.created_at DESC`,
            { params: [ownerMembershipId] }
        )
    }

    /** Returns null when the owner already holds the maximum number of active keys. */
    async issue(ownerMembershipId: string, name: string): Promise<IssuedKey | null> {
        const key = DeveloperKeysService.generateKey()

        return pgAdmin.transaction(async tx => {
            // Serialises concurrent issues for one owner so the limit cannot be raced past.
            await tx.queryRow("SELECT pg_advisory_xact_lock($1::bigint)", {
                params: [ownerMembershipId]
            })

            const active = await tx.queryRow<{ count: number }>(
                `SELECT COUNT(*)::int AS "count"
                 FROM api_access.key k
                 JOIN api_access.consumer c ON c.id = k.consumer_id
                 WHERE c.owner_membership_id = $1::bigint AND k.revoked_at IS NULL`,
                { params: [ownerMembershipId] }
            )
            if ((active?.count ?? 0) >= MAX_ACTIVE_KEYS_PER_OWNER) return null

            const consumer = await tx.queryRow<{ id: string }>(
                `INSERT INTO api_access.consumer (name, kind, tier_id, owner_membership_id)
                 VALUES ($1, 'third_party', 'public', $2::bigint)
                 RETURNING id::text AS "id"`,
                { params: [name, ownerMembershipId] }
            )

            const row = await tx.queryRow<DeveloperKey>(
                `INSERT INTO api_access.key (consumer_id, key_hash, key_prefix)
                 VALUES ($1::bigint, $2, $3)
                 RETURNING id::text AS "id", key_prefix AS "prefix", created_at AS "createdAt",
                           last_used_at AS "lastUsedAt", revoked_at AS "revokedAt"`,
                { params: [consumer!.id, DeveloperKeysService.hash(key), key.slice(0, 8)] }
            )

            return { ...row!, key }
        })
    }

    /** Revokes one of the owner's keys. Returns false if it is not theirs or is already revoked. */
    async revoke(ownerMembershipId: string, keyId: string): Promise<boolean> {
        const row = await pgAdmin.queryRow<{ id: string }>(
            `UPDATE api_access.key k
             SET revoked_at = NOW()
             FROM api_access.consumer c
             WHERE k.id = $1::bigint AND c.id = k.consumer_id
               AND c.owner_membership_id = $2::bigint AND k.revoked_at IS NULL
             RETURNING k.id::text AS "id"`,
            { params: [keyId, ownerMembershipId] }
        )
        return row !== null
    }
}
