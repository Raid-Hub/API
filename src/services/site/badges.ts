import { PostgresBadgeStore, type Badge, type BadgeStore } from "./badge-store"
import { ProfileDirectoryService, type DestinyAccount } from "./profile-directory"

export type { Badge } from "./badge-store"

export type BadgeHolder = {
    destinyMembershipId: bigint
    vanity: string | null
    badges: Badge[]
}

export type BadgeChangeResult =
    | { outcome: "changed"; holder: BadgeHolder }
    | { outcome: "badge_not_found" }
    | { outcome: "profile_not_found" }
    | { outcome: "not_linked" }

export class BadgesService {
    constructor(
        private readonly store: BadgeStore = new PostgresBadgeStore(),
        private readonly directory: Pick<
            ProfileDirectoryService,
            "findAccount"
        > = new ProfileDirectoryService()
    ) {}

    list(): Promise<Badge[]> {
        return this.store.list()
    }

    /** Returns false if the id is already taken. */
    create(badge: Badge): Promise<boolean> {
        return this.store.create(badge)
    }

    /**
     * Null when RaidHub has no record of the account. An account nobody signed in under holds no
     * badges, which is a different answer.
     */
    async heldByAccount(destinyMembershipId: bigint): Promise<BadgeHolder | null> {
        const account = await this.directory.findAccount(destinyMembershipId)
        return account && this.holderOf(account)
    }

    award(badgeId: string, destinyMembershipId: bigint): Promise<BadgeChangeResult> {
        return this.change(badgeId, destinyMembershipId, (id, bungie) =>
            this.store.award(id, bungie)
        )
    }

    revoke(badgeId: string, destinyMembershipId: bigint): Promise<BadgeChangeResult> {
        return this.change(badgeId, destinyMembershipId, (id, bungie) =>
            this.store.revoke(id, bungie)
        )
    }

    private async change(
        badgeId: string,
        destinyMembershipId: bigint,
        apply: (badgeId: string, bungieMembershipId: bigint) => Promise<void>
    ): Promise<BadgeChangeResult> {
        if (!(await this.store.find(badgeId))) return { outcome: "badge_not_found" }

        const account = await this.directory.findAccount(destinyMembershipId)
        if (!account) return { outcome: "profile_not_found" }
        if (account.bungieMembershipId === null) return { outcome: "not_linked" }

        await apply(badgeId, account.bungieMembershipId)
        return { outcome: "changed", holder: await this.holderOf(account) }
    }

    private async holderOf(account: DestinyAccount): Promise<BadgeHolder> {
        return {
            destinyMembershipId: account.destinyMembershipId,
            vanity: account.vanity,
            badges:
                account.bungieMembershipId === null
                    ? []
                    : await this.store.heldBy(account.bungieMembershipId)
        }
    }
}
