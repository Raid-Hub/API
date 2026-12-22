import { pgAdmin, pgReader } from "@/integrations/postgres"

export type Badge = {
    id: string
    name: string
    description: string
    icon: string
}

export interface BadgeStore {
    list(): Promise<Badge[]>
    find(badgeId: string): Promise<Badge | null>
    /** Returns false if a badge with that id already exists. */
    create(badge: Badge): Promise<boolean>
    heldBy(bungieMembershipId: bigint): Promise<Badge[]>
    /** Idempotent: awarding a held badge changes nothing. */
    award(badgeId: string, bungieMembershipId: bigint): Promise<void>
    /** Idempotent: revoking a badge that is not held changes nothing. */
    revoke(badgeId: string, bungieMembershipId: bigint): Promise<void>
}

const COLUMNS = `b.id AS "id", b.name AS "name", b.description AS "description", b.icon AS "icon"`

export class PostgresBadgeStore implements BadgeStore {
    list() {
        return pgReader.queryRows<Badge>(`SELECT ${COLUMNS} FROM site.badge b ORDER BY b.id`)
    }

    find(badgeId: string) {
        return pgReader.queryRow<Badge>(`SELECT ${COLUMNS} FROM site.badge b WHERE b.id = $1`, {
            params: [badgeId]
        })
    }

    async create(badge: Badge) {
        const inserted = await pgAdmin.queryRow<{ id: string }>(
            `INSERT INTO site.badge (id, name, description, icon)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (id) DO NOTHING
             RETURNING id`,
            { params: [badge.id, badge.name, badge.description, badge.icon] }
        )
        return inserted !== null
    }

    heldBy(bungieMembershipId: bigint) {
        return pgReader.queryRows<Badge>(
            `SELECT ${COLUMNS}
             FROM site.badge_award a
             JOIN site.badge b ON b.id = a.badge_id
             WHERE a.bungie_membership_id = $1::bigint
             ORDER BY a.created_at, b.id`,
            { params: [bungieMembershipId] }
        )
    }

    async award(badgeId: string, bungieMembershipId: bigint) {
        await pgAdmin.queryRow(
            `INSERT INTO site.badge_award (badge_id, bungie_membership_id)
             VALUES ($1, $2::bigint)
             ON CONFLICT DO NOTHING`,
            { params: [badgeId, bungieMembershipId] }
        )
    }

    async revoke(badgeId: string, bungieMembershipId: bigint) {
        await pgAdmin.queryRow(
            `DELETE FROM site.badge_award WHERE badge_id = $1 AND bungie_membership_id = $2::bigint`,
            { params: [badgeId, bungieMembershipId] }
        )
    }
}
