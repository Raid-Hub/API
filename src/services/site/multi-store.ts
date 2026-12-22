import { pgAdmin, pgReader } from "@/integrations/postgres"

export type StoredMulti = {
    id: string
    name: string
    ownerBungieMembershipId: bigint
    instanceIds: bigint[]
    createdAt: Date
    updatedAt: Date
}

export type NewMulti = Pick<StoredMulti, "id" | "name" | "ownerBungieMembershipId" | "instanceIds">

export type MultiChange = { name: string; add: bigint[]; remove: bigint[] }

/** Operations available while one multi is locked against concurrent edits. */
export interface MultiTransaction {
    load(): Promise<StoredMulti | null>
    apply(change: MultiChange): Promise<StoredMulti>
}

export interface MultiStore {
    find(id: string): Promise<StoredMulti | null>
    create(multi: NewMulti): Promise<StoredMulti>
    withMultiLock<T>(id: string, work: (tx: MultiTransaction) => Promise<T>): Promise<T>
}

type Queryable = Pick<typeof pgAdmin, "queryRow" | "queryRows">

type MultiRow = Omit<StoredMulti, "instanceIds">

const MULTI_COLUMNS = `id, name, owner_membership_id AS "ownerBungieMembershipId",
                       created_at AS "createdAt", updated_at AS "updatedAt"`

class MultiQueries {
    static async load(db: Queryable, id: string, lock: boolean): Promise<StoredMulti | null> {
        const multi = await db.queryRow<MultiRow>(
            `SELECT ${MULTI_COLUMNS} FROM site.multi WHERE id = $1 ${lock ? "FOR UPDATE" : ""}`,
            { params: [id] }
        )
        if (!multi) return null
        const instances = await db.queryRows<{ instanceId: bigint }>(
            `SELECT instance_id AS "instanceId" FROM site.multi_instance
             WHERE multi_id = $1 ORDER BY created_at, instance_id`,
            { params: [id] }
        )
        return { ...multi, instanceIds: instances.map(i => i.instanceId) }
    }
}

export class PostgresMultiStore implements MultiStore {
    find(id: string) {
        return MultiQueries.load(pgReader, id, false)
    }

    async create(multi: NewMulti): Promise<StoredMulti> {
        return pgAdmin.transaction(async tx => {
            await tx.queryRow(
                `INSERT INTO site.multi (id, name, owner_membership_id) VALUES ($1, $2, $3::bigint)`,
                { params: [multi.id, multi.name, multi.ownerBungieMembershipId] }
            )
            await tx.queryRow(
                `INSERT INTO site.multi_instance (multi_id, instance_id)
                 SELECT $1, UNNEST($2::bigint[])`,
                { params: [multi.id, multi.instanceIds] }
            )
            return (await MultiQueries.load(tx, multi.id, false))!
        })
    }

    withMultiLock<T>(id: string, work: (tx: MultiTransaction) => Promise<T>): Promise<T> {
        return pgAdmin.transaction(async tx =>
            work({
                load: () => MultiQueries.load(tx, id, true),
                apply: async change => {
                    await tx.queryRow(
                        `UPDATE site.multi SET name = $2, updated_at = NOW() WHERE id = $1`,
                        { params: [id, change.name] }
                    )
                    await tx.queryRow(
                        `DELETE FROM site.multi_instance
                         WHERE multi_id = $1 AND instance_id = ANY($2::bigint[])`,
                        { params: [id, change.remove] }
                    )
                    await tx.queryRow(
                        `INSERT INTO site.multi_instance (multi_id, instance_id)
                         SELECT $1, UNNEST($2::bigint[])
                         ON CONFLICT DO NOTHING`,
                        { params: [id, change.add] }
                    )
                    return (await MultiQueries.load(tx, id, false))!
                }
            })
        )
    }
}
