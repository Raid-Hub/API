import type {
    DeveloperKey,
    DeveloperKeyStore,
    KeyIssueTransaction,
    OwnerConsumer
} from "@/services/api-access/developer-key-store"
import type { KeyOwner } from "@/services/api-access/key-owner"

type FakeConsumer = {
    id: string
    status: string
    profileId: string | null
    bungieMembershipId: string | null
}

type FakeKey = DeveloperKey & { consumerId: string }

/** In-memory stand-in for the consumer and key tables, enforcing one consumer per owner. */
export class FakeDeveloperKeyStore implements DeveloperKeyStore {
    readonly consumers: FakeConsumer[] = []
    private readonly keys: FakeKey[] = []
    private nextId = 1

    seedLegacyConsumer(bungieMembershipId: string, status = "active"): FakeConsumer {
        const consumer = { id: String(this.nextId++), status, profileId: null, bungieMembershipId }
        this.consumers.push(consumer)
        return consumer
    }

    private owns(owner: KeyOwner, consumer: FakeConsumer): boolean {
        if (owner.kind === "legacy") return consumer.bungieMembershipId === owner.bungieMembershipId
        if (consumer.profileId !== null) return consumer.profileId === owner.profileId
        return (
            consumer.bungieMembershipId !== null &&
            owner.bungieMembershipIds.includes(consumer.bungieMembershipId)
        )
    }

    async list(owner: KeyOwner): Promise<DeveloperKey[]> {
        return this.keys.filter(k => this.owns(owner, this.consumerOf(k))).map(k => this.view(k))
    }

    async revoke(owner: KeyOwner, keyId: string): Promise<boolean> {
        const key = this.keys.find(k => k.id === keyId)
        if (!key || key.revokedAt || !this.owns(owner, this.consumerOf(key))) return false
        key.revokedAt = new Date()
        return true
    }

    async withOwnerLock<T>(
        owner: KeyOwner,
        work: (tx: KeyIssueTransaction) => Promise<T>
    ): Promise<T> {
        return work({
            ensureConsumer: async () => this.ensureConsumer(owner),
            countActiveKeys: async consumerId =>
                this.keys.filter(k => k.consumerId === consumerId && !k.revokedAt).length,
            insertKey: async (consumerId, _hash, prefix, name) => {
                const key: FakeKey = {
                    id: String(this.nextId++),
                    consumerId,
                    name,
                    prefix,
                    createdAt: new Date(),
                    lastUsedAt: null,
                    revokedAt: null
                }
                this.keys.push(key)
                return this.view(key)
            }
        })
    }

    private ensureConsumer(owner: KeyOwner): OwnerConsumer {
        if (owner.kind === "legacy") {
            const found = this.consumers.find(
                c => c.bungieMembershipId === owner.bungieMembershipId
            )
            if (found) return found
            return this.create(null, owner.bungieMembershipId)
        }

        const own = this.consumers.find(c => c.profileId === owner.profileId)
        if (own) return own
        const legacy = this.consumers.find(
            c =>
                c.profileId === null &&
                c.bungieMembershipId !== null &&
                owner.bungieMembershipIds.includes(c.bungieMembershipId)
        )
        if (legacy) {
            legacy.profileId = owner.profileId
            return legacy
        }
        return this.create(owner.profileId, null)
    }

    private create(profileId: string | null, bungieMembershipId: string | null): FakeConsumer {
        const consumer = {
            id: String(this.nextId++),
            status: "active",
            profileId,
            bungieMembershipId
        }
        this.consumers.push(consumer)
        return consumer
    }

    private consumerOf(key: FakeKey): FakeConsumer {
        return this.consumers.find(c => c.id === key.consumerId)!
    }

    private view({ consumerId: _consumerId, ...key }: FakeKey): DeveloperKey {
        return key
    }
}
