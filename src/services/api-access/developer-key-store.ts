import { pgAdmin } from "@/integrations/postgres"
import { KeyOwners, type KeyOwner } from "./key-owner"

export type DeveloperKey = {
    id: string
    name: string | null
    prefix: string
    createdAt: Date
    lastUsedAt: Date | null
    revokedAt: Date | null
}

export type OwnerConsumer = { id: string; status: string }

/** Operations available while one owner's issuance is serialised. */
export interface KeyIssueTransaction {
    /** The owner's single consumer, created (or adopted from a legacy owner) if absent. */
    ensureConsumer(name: string): Promise<OwnerConsumer>
    countActiveKeys(consumerId: string): Promise<number>
    insertKey(
        consumerId: string,
        keyHash: Buffer,
        prefix: string,
        name: string
    ): Promise<DeveloperKey>
}

export interface DeveloperKeyStore {
    list(owner: KeyOwner): Promise<DeveloperKey[]>
    revoke(owner: KeyOwner, keyId: string): Promise<boolean>
    /** Runs work with every other issuance for the same owner held off. */
    withOwnerLock<T>(owner: KeyOwner, work: (tx: KeyIssueTransaction) => Promise<T>): Promise<T>
}

type Queryable = Pick<typeof pgAdmin, "queryRow" | "queryRows">

const KEY_COLUMNS = `k.id::text AS "id", k.name AS "name", k.key_prefix AS "prefix", k.created_at AS "createdAt",
                    k.last_used_at AS "lastUsedAt", k.revoked_at AS "revokedAt"`

export class PostgresDeveloperKeyStore implements DeveloperKeyStore {
    /**
     * Matches the owner's consumers. A profile also matches a consumer still keyed only by one of
     * its Bungie accounts, which ensureConsumer adopts on the first issue.
     */
    private static ownerClause(owner: KeyOwner, firstParam: number) {
        if (owner.kind === "profile") {
            return {
                sql: `(c.owner_profile_id = $${firstParam}
                       OR (c.owner_profile_id IS NULL AND c.owner_membership_id = ANY($${firstParam + 1}::bigint[])))`,
                params: [owner.profileId, owner.bungieMembershipIds]
            }
        }
        return {
            sql: `c.owner_membership_id = $${firstParam}::bigint`,
            params: [owner.bungieMembershipId]
        }
    }

    async list(owner: KeyOwner): Promise<DeveloperKey[]> {
        const clause = PostgresDeveloperKeyStore.ownerClause(owner, 1)
        return pgAdmin.queryRows<DeveloperKey>(
            `SELECT ${KEY_COLUMNS}
             FROM api_access.key k
             JOIN api_access.consumer c ON c.id = k.consumer_id
             WHERE ${clause.sql} AND c.kind = 'third_party'
             ORDER BY k.created_at DESC`,
            { params: clause.params }
        )
    }

    async revoke(owner: KeyOwner, keyId: string): Promise<boolean> {
        const clause = PostgresDeveloperKeyStore.ownerClause(owner, 2)
        const row = await pgAdmin.queryRow<{ id: string }>(
            `UPDATE api_access.key k
             SET revoked_at = NOW()
             FROM api_access.consumer c
             WHERE k.id = $1::bigint AND c.id = k.consumer_id
               AND ${clause.sql} AND c.kind = 'third_party' AND k.revoked_at IS NULL
             RETURNING k.id::text AS "id"`,
            { params: [keyId, ...clause.params] }
        )
        return row !== null
    }

    async withOwnerLock<T>(
        owner: KeyOwner,
        work: (tx: KeyIssueTransaction) => Promise<T>
    ): Promise<T> {
        return pgAdmin.transaction(async tx => {
            // The two-int form keeps this lock out of the namespace of any other advisory lock.
            await tx.queryRow(
                "SELECT pg_advisory_xact_lock(hashtext('api_access.issue_key'), hashtext($1))",
                { params: [KeyOwners.lockKey(owner)] }
            )
            return work(new PostgresKeyIssueTransaction(owner, tx))
        })
    }
}

class PostgresKeyIssueTransaction implements KeyIssueTransaction {
    constructor(
        private readonly owner: KeyOwner,
        private readonly tx: Queryable
    ) {}

    async ensureConsumer(name: string): Promise<OwnerConsumer> {
        const consumer =
            this.owner.kind === "profile"
                ? await this.ensureProfileConsumer(this.owner, name)
                : await this.tx.queryRow<OwnerConsumer>(
                      `INSERT INTO api_access.consumer (name, kind, tier_id, owner_membership_id)
                       VALUES ($1, 'third_party', 'public', $2::bigint)
                       ON CONFLICT (owner_membership_id) WHERE kind = 'third_party' AND owner_membership_id IS NOT NULL
                       DO UPDATE SET updated_at = NOW()
                       RETURNING id::text AS "id", status`,
                      { params: [name, this.owner.bungieMembershipId] }
                  )
        return consumer!
    }

    private async ensureProfileConsumer(
        owner: Extract<KeyOwner, { kind: "profile" }>,
        name: string
    ): Promise<OwnerConsumer> {
        const existing = await this.tx.queryRow<OwnerConsumer>(
            `SELECT id::text AS "id", status FROM api_access.consumer
             WHERE kind = 'third_party' AND owner_profile_id = $1`,
            { params: [owner.profileId] }
        )
        if (existing) return existing

        const adopted = await this.tx.queryRow<OwnerConsumer>(
            `UPDATE api_access.consumer SET owner_profile_id = $1, updated_at = NOW()
             WHERE id = (
                 SELECT id FROM api_access.consumer
                 WHERE kind = 'third_party' AND owner_profile_id IS NULL
                   AND owner_membership_id = ANY($2::bigint[])
                 ORDER BY id LIMIT 1
                 FOR UPDATE
             ) AND owner_profile_id IS NULL
             RETURNING id::text AS "id", status`,
            { params: [owner.profileId, owner.bungieMembershipIds] }
        )
        if (adopted) return adopted

        const created = await this.tx.queryRow<OwnerConsumer>(
            `INSERT INTO api_access.consumer (name, kind, tier_id, owner_profile_id)
             VALUES ($1, 'third_party', 'public', $2)
             RETURNING id::text AS "id", status`,
            { params: [name, owner.profileId] }
        )
        return created!
    }

    async countActiveKeys(consumerId: string): Promise<number> {
        const row = await this.tx.queryRow<{ count: number }>(
            `SELECT COUNT(*)::int AS "count" FROM api_access.key
             WHERE consumer_id = $1::bigint AND revoked_at IS NULL`,
            { params: [consumerId] }
        )
        return row?.count ?? 0
    }

    async insertKey(
        consumerId: string,
        keyHash: Buffer,
        prefix: string,
        name: string
    ): Promise<DeveloperKey> {
        const row = await this.tx.queryRow<DeveloperKey>(
            `INSERT INTO api_access.key (consumer_id, key_hash, key_prefix, name)
             VALUES ($1::bigint, $2, $3, $4)
             RETURNING id::text AS "id", name AS "name", key_prefix AS "prefix", created_at AS "createdAt",
                       last_used_at AS "lastUsedAt", revoked_at AS "revokedAt"`,
            { params: [consumerId, keyHash, prefix, name] }
        )
        return row!
    }
}
