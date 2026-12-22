import { createHash, randomBytes } from "crypto"
import {
    PostgresDeveloperKeyStore,
    type DeveloperKey,
    type DeveloperKeyStore
} from "./developer-key-store"
import type { KeyOwner } from "./key-owner"

export type { DeveloperKey } from "./developer-key-store"

export const MAX_ACTIVE_KEYS_PER_OWNER = 3

export type IssuedKey = DeveloperKey & { key: string }

export type IssueResult =
    | { outcome: "issued"; key: IssuedKey }
    | { outcome: "limit" }
    | { outcome: "suspended" }

export class DeveloperKeysService {
    constructor(private readonly store: DeveloperKeyStore = new PostgresDeveloperKeyStore()) {}

    static generateKey(): string {
        return `rh_${randomBytes(32).toString("base64url")}`
    }

    static hash(key: string): Buffer {
        return createHash("sha256").update(key).digest()
    }

    async list(owner: KeyOwner): Promise<DeveloperKey[]> {
        return this.store.list(owner)
    }

    async issue(owner: KeyOwner, name: string): Promise<IssueResult> {
        const key = DeveloperKeysService.generateKey()

        // The owner lock serialises concurrent issues so the limit cannot be raced past.
        return this.store.withOwnerLock(owner, async tx => {
            // One consumer per owner, so every key shares a quota and a suspension covers them all.
            const consumer = await tx.ensureConsumer(name)
            if (consumer.status !== "active") return { outcome: "suspended" }

            if ((await tx.countActiveKeys(consumer.id)) >= MAX_ACTIVE_KEYS_PER_OWNER) {
                return { outcome: "limit" }
            }

            const row = await tx.insertKey(
                consumer.id,
                DeveloperKeysService.hash(key),
                key.slice(0, 8),
                name
            )
            return { outcome: "issued", key: { ...row, key } }
        })
    }

    /** Revokes one of the owner's keys. Returns false if it is not theirs or is already revoked. */
    async revoke(owner: KeyOwner, keyId: string): Promise<boolean> {
        return this.store.revoke(owner, keyId)
    }
}
