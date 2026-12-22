import {
    PostgresMultiStore,
    type MultiChange,
    type MultiStore,
    type StoredMulti
} from "./multi-store"
import type { SiteActor } from "./site-actor"
import { Ulid } from "./ulid"

export const MIN_MULTI_INSTANCES = 2
export const MAX_MULTI_INSTANCES = 50

export type MultiView = Omit<StoredMulti, "ownerBungieMembershipId"> & {
    ownedByCaller: boolean
}

export type CreateMultiResult =
    | { outcome: "created"; multi: MultiView }
    | { outcome: "size"; count: number }

export type UpdateMultiResult =
    | { outcome: "updated"; multi: MultiView }
    | { outcome: "not_found" }
    | { outcome: "forbidden" }
    | { outcome: "size"; count: number }

export class MultisService {
    constructor(
        private readonly store: MultiStore = new PostgresMultiStore(),
        private readonly newId: () => string = () => Ulid.generate()
    ) {}

    async get(id: string, viewer: SiteActor | null): Promise<MultiView | null> {
        const multi = await this.store.find(id)
        return multi && this.view(multi, viewer)
    }

    async create(
        owner: SiteActor,
        name: string,
        instanceIds: bigint[]
    ): Promise<CreateMultiResult> {
        const unique = [...new Set(instanceIds)]
        if (!MultisService.sizeAllowed(unique.length))
            return { outcome: "size", count: unique.length }

        const multi = await this.store.create({
            id: this.newId(),
            name,
            ownerBungieMembershipId: owner.bungieMembershipId,
            instanceIds: unique
        })
        return { outcome: "created", multi: this.view(multi, owner) }
    }

    /** Adds and removes are applied together, and the result must still be a valid multi. */
    async update(
        editor: SiteActor,
        id: string,
        change: { name: string; add?: bigint[]; remove?: bigint[] }
    ): Promise<UpdateMultiResult> {
        return this.store.withMultiLock(id, async tx => {
            const current = await tx.load()
            if (!current) return { outcome: "not_found" }
            if (!editor.owns(current.ownerBungieMembershipId)) return { outcome: "forbidden" }

            const remove = new Set(change.remove ?? [])
            const resulting = new Set(current.instanceIds.filter(i => !remove.has(i)))
            for (const instanceId of change.add ?? []) resulting.add(instanceId)
            if (!MultisService.sizeAllowed(resulting.size)) {
                return { outcome: "size", count: resulting.size }
            }

            const applied: MultiChange = {
                name: change.name,
                add: [...resulting].filter(i => !current.instanceIds.includes(i)),
                remove: current.instanceIds.filter(i => !resulting.has(i))
            }
            return { outcome: "updated", multi: this.view(await tx.apply(applied), editor) }
        })
    }

    private static sizeAllowed(count: number): boolean {
        return count >= MIN_MULTI_INSTANCES && count <= MAX_MULTI_INSTANCES
    }

    private view(multi: StoredMulti, viewer: SiteActor | null): MultiView {
        const { ownerBungieMembershipId, ...rest } = multi
        return { ...rest, ownedByCaller: viewer?.owns(ownerBungieMembershipId) ?? false }
    }
}
