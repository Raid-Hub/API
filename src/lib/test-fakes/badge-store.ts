import type { Badge, BadgeStore } from "@/services/site/badge-store"

/** In-memory stand-in for site.badge and site.badge_award. */
export class FakeBadgeStore implements BadgeStore {
    private readonly badges = new Map<string, Badge>()
    private readonly awards: { badgeId: string; bungieMembershipId: bigint }[] = []

    async list() {
        return [...this.badges.values()].sort((a, b) => a.id.localeCompare(b.id))
    }

    async find(badgeId: string) {
        return this.badges.get(badgeId) ?? null
    }

    async create(badge: Badge) {
        if (this.badges.has(badge.id)) return false
        this.badges.set(badge.id, badge)
        return true
    }

    async heldBy(bungieMembershipId: bigint) {
        return this.awards
            .filter(a => a.bungieMembershipId === bungieMembershipId)
            .map(a => this.badges.get(a.badgeId)!)
    }

    async award(badgeId: string, bungieMembershipId: bigint) {
        if (
            !this.awards.some(
                a => a.badgeId === badgeId && a.bungieMembershipId === bungieMembershipId
            )
        ) {
            this.awards.push({ badgeId, bungieMembershipId })
        }
    }

    async revoke(badgeId: string, bungieMembershipId: bigint) {
        const index = this.awards.findIndex(
            a => a.badgeId === badgeId && a.bungieMembershipId === bungieMembershipId
        )
        if (index >= 0) this.awards.splice(index, 1)
    }
}
