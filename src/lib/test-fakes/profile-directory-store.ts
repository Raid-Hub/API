import type {
    DestinyAccount,
    ProfileDirectoryStore,
    SaveVanityResult
} from "@/services/site/profile-directory-store"

/** In-memory stand-in for site.destiny_account, enforcing one holder per vanity. */
export class FakeProfileDirectoryStore implements ProfileDirectoryStore {
    private readonly accounts = new Map<bigint, DestinyAccount>()

    seed(account: Partial<DestinyAccount> & Pick<DestinyAccount, "destinyMembershipId">) {
        this.accounts.set(account.destinyMembershipId, {
            destinyMembershipType: 3,
            bungieMembershipId: null,
            isPrimary: false,
            vanity: null,
            ...account
        })
    }

    async findByDestinyId(destinyMembershipId: bigint) {
        return this.accounts.get(destinyMembershipId) ?? null
    }

    async findByVanity(vanity: string) {
        return [...this.accounts.values()].find(a => a.vanity === vanity) ?? null
    }

    async findPrimaryOfBungieAccount(bungieMembershipId: bigint) {
        return (
            [...this.accounts.values()].find(
                a => a.bungieMembershipId === bungieMembershipId && a.isPrimary
            ) ?? null
        )
    }

    async findPrimaryOfBungieAccounts(bungieMembershipIds: bigint[]) {
        return [...this.accounts.values()].filter(
            a =>
                a.isPrimary &&
                a.bungieMembershipId !== null &&
                bungieMembershipIds.includes(a.bungieMembershipId)
        )
    }

    async listWithVanity(offset: number, limit: number) {
        return [...this.accounts.values()]
            .filter(a => a.vanity !== null)
            .sort((a, b) => a.vanity!.localeCompare(b.vanity!))
            .slice(offset, offset + limit)
    }

    async saveVanity(
        account: Pick<DestinyAccount, "destinyMembershipId" | "destinyMembershipType">,
        vanity: string
    ): Promise<SaveVanityResult> {
        const holder = await this.findByVanity(vanity)
        if (holder && holder.destinyMembershipId !== account.destinyMembershipId) {
            return { outcome: "taken" }
        }
        const existing = this.accounts.get(account.destinyMembershipId)
        const saved: DestinyAccount = existing
            ? { ...existing, vanity }
            : {
                  ...account,
                  bungieMembershipId: null,
                  isPrimary: false,
                  vanity
              }
        this.accounts.set(saved.destinyMembershipId, saved)
        return { outcome: "saved", account: saved }
    }

    async clearVanity(vanity: string) {
        const holder = await this.findByVanity(vanity)
        if (!holder) return null
        const cleared = { ...holder, vanity: null }
        this.accounts.set(holder.destinyMembershipId, cleared)
        return cleared
    }
}
