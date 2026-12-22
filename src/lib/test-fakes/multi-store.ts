import type {
    MultiChange,
    MultiStore,
    MultiTransaction,
    NewMulti,
    StoredMulti
} from "@/services/site/multi-store"

/** In-memory stand-in for site.multi and site.multi_instance. */
export class FakeMultiStore implements MultiStore {
    private readonly multis = new Map<string, StoredMulti>()

    async find(id: string) {
        return this.multis.get(id) ?? null
    }

    async create(multi: NewMulti) {
        const stored: StoredMulti = {
            ...multi,
            instanceIds: [...multi.instanceIds],
            createdAt: new Date(0),
            updatedAt: new Date(0)
        }
        this.multis.set(stored.id, stored)
        return stored
    }

    async withMultiLock<T>(id: string, work: (tx: MultiTransaction) => Promise<T>): Promise<T> {
        return work({
            load: async () => this.multis.get(id) ?? null,
            apply: async (change: MultiChange) => {
                const multi = this.multis.get(id)!
                multi.name = change.name
                multi.instanceIds = [
                    ...multi.instanceIds.filter(i => !change.remove.includes(i)),
                    ...change.add
                ]
                return multi
            }
        })
    }
}
