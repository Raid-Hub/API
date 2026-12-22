import { pgAdmin } from "@/integrations/postgres"
import { createHash, randomBytes } from "crypto"

export const MAX_ACTIVE_KEYS_PER_OWNER = 3

export type DeveloperKey = {
    id: string
    name: string | null
    prefix: string
    createdAt: Date
    lastUsedAt: Date | null
    revokedAt: Date | null
}

export type IssuedKey = DeveloperKey & { key: string }

export type IssueResult =
    | { outcome: "issued"; key: IssuedKey }
    | { outcome: "limit" }
    | { outcome: "suspended" }

export class DeveloperKeysService {
    static generateKey(): string {
        return `rh_${randomBytes(32).toString("base64url")}`
    }

    static hash(key: string): Buffer {
        return createHash("sha256").update(key).digest()
    }

    async list(ownerMembershipId: string): Promise<DeveloperKey[]> {
        return pgAdmin.queryRows<DeveloperKey>(
            `SELECT k.id::text AS "id", k.name AS "name", k.key_prefix AS "prefix", k.created_at AS "createdAt",
                    k.last_used_at AS "lastUsedAt", k.revoked_at AS "revokedAt"
             FROM api_access.key k
             JOIN api_access.consumer c ON c.id = k.consumer_id
             WHERE c.owner_membership_id = $1::bigint AND c.kind = 'third_party'
             ORDER BY k.created_at DESC`,
            { params: [ownerMembershipId] }
        )
    }

    async issue(ownerMembershipId: string, name: string): Promise<IssueResult> {
        const key = DeveloperKeysService.generateKey()

        return pgAdmin.transaction(async tx => {
            // Serialises concurrent issues for one owner so the limit cannot be raced past. The
            // two-int form keeps this lock out of the namespace of any other advisory lock.
            await tx.queryRow(
                "SELECT pg_advisory_xact_lock(hashtext('api_access.issue_key'), hashtext($1))",
                { params: [ownerMembershipId] }
            )

            // One consumer per owner, so every key shares a quota and a suspension covers them all.
            const consumer = await tx.queryRow<{ id: string; status: string }>(
                `INSERT INTO api_access.consumer (name, kind, tier_id, owner_membership_id)
                 VALUES ($1, 'third_party', 'public', $2::bigint)
                 ON CONFLICT (owner_membership_id) WHERE kind = 'third_party' AND owner_membership_id IS NOT NULL
                 DO UPDATE SET updated_at = NOW()
                 RETURNING id::text AS "id", status`,
                { params: [name, ownerMembershipId] }
            )
            if (consumer!.status !== "active") return { outcome: "suspended" }

            const active = await tx.queryRow<{ count: number }>(
                `SELECT COUNT(*)::int AS "count" FROM api_access.key
                 WHERE consumer_id = $1::bigint AND revoked_at IS NULL`,
                { params: [consumer!.id] }
            )
            if ((active?.count ?? 0) >= MAX_ACTIVE_KEYS_PER_OWNER) return { outcome: "limit" }

            const row = await tx.queryRow<DeveloperKey>(
                `INSERT INTO api_access.key (consumer_id, key_hash, key_prefix, name)
                 VALUES ($1::bigint, $2, $3, $4)
                 RETURNING id::text AS "id", name AS "name", key_prefix AS "prefix", created_at AS "createdAt",
                           last_used_at AS "lastUsedAt", revoked_at AS "revokedAt"`,
                { params: [consumer!.id, DeveloperKeysService.hash(key), key.slice(0, 8), name] }
            )

            return { outcome: "issued", key: { ...row!, key } }
        })
    }

    /** Revokes one of the owner's keys. Returns false if it is not theirs or is already revoked. */
    async revoke(ownerMembershipId: string, keyId: string): Promise<boolean> {
        const row = await pgAdmin.queryRow<{ id: string }>(
            `UPDATE api_access.key k
             SET revoked_at = NOW()
             FROM api_access.consumer c
             WHERE k.id = $1::bigint AND c.id = k.consumer_id
               AND c.owner_membership_id = $2::bigint AND c.kind = 'third_party' AND k.revoked_at IS NULL
             RETURNING k.id::text AS "id"`,
            { params: [keyId, ownerMembershipId] }
        )
        return row !== null
    }
}
