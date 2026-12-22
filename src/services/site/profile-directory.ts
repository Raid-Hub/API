import { getPlayer } from "@/services/player"
import {
    PostgresProfileDirectoryStore,
    type DestinyAccount,
    type ProfileDirectoryStore
} from "./profile-directory-store"

export type { DestinyAccount } from "./profile-directory-store"

export type AccountRef = Pick<DestinyAccount, "destinyMembershipId" | "destinyMembershipType">

export type SiteProfile = AccountRef & {
    vanity: string | null
    primaryAccount: AccountRef | null
}

export type SetVanityResult =
    | { outcome: "set"; profile: SiteProfile }
    | { outcome: "player_not_found" }
    | { outcome: "taken" }

export type PlayerLookup = (
    destinyMembershipId: bigint
) => Promise<{ membershipType: number | null } | null>

export class ProfileDirectoryService {
    constructor(
        private readonly store: ProfileDirectoryStore = new PostgresProfileDirectoryStore(),
        private readonly findPlayer: PlayerLookup = getPlayer
    ) {}

    async byVanity(vanity: string): Promise<SiteProfile | null> {
        const account = await this.store.findByVanity(vanity)
        return account && this.toProfile(account)
    }

    async byDestinyId(destinyMembershipId: bigint): Promise<SiteProfile | null> {
        const account = await this.store.findByDestinyId(destinyMembershipId)
        return account && this.toProfile(account)
    }

    /** The raw account row, for services that need its Bungie link. */
    findAccount(destinyMembershipId: bigint): Promise<DestinyAccount | null> {
        return this.store.findByDestinyId(destinyMembershipId)
    }

    /** Each given Bungie account's primary Destiny account; accounts with none are left out. */
    async primaryAccountsOf(bungieMembershipIds: bigint[]): Promise<Map<bigint, AccountRef>> {
        if (bungieMembershipIds.length === 0) return new Map()
        const primaries = await this.store.findPrimaryOfBungieAccounts(bungieMembershipIds)
        return new Map(
            primaries.map(a => [
                a.bungieMembershipId!,
                {
                    destinyMembershipId: a.destinyMembershipId,
                    destinyMembershipType: a.destinyMembershipType
                }
            ])
        )
    }

    async listWithVanity(page: number, limit: number): Promise<SiteProfile[]> {
        const accounts = await this.store.listWithVanity((page - 1) * limit, limit)
        return Promise.all(accounts.map(account => this.toProfile(account)))
    }

    async setVanity(destinyMembershipId: bigint, vanity: string): Promise<SetVanityResult> {
        const existing = await this.store.findByDestinyId(destinyMembershipId)
        const destinyMembershipType =
            existing?.destinyMembershipType ??
            (await this.findPlayer(destinyMembershipId))?.membershipType

        if (destinyMembershipType === undefined || destinyMembershipType === null) {
            return { outcome: "player_not_found" }
        }

        const saved = await this.store.saveVanity(
            { destinyMembershipId, destinyMembershipType },
            vanity
        )
        if (saved.outcome === "taken") return { outcome: "taken" }

        return { outcome: "set", profile: await this.toProfile(saved.account) }
    }

    async clearVanity(vanity: string): Promise<SiteProfile | null> {
        const cleared = await this.store.clearVanity(vanity)
        return cleared && this.toProfile(cleared)
    }

    private async toProfile(account: DestinyAccount): Promise<SiteProfile> {
        const primary = await this.primaryOf(account)
        return {
            destinyMembershipId: account.destinyMembershipId,
            destinyMembershipType: account.destinyMembershipType,
            vanity: account.vanity,
            primaryAccount: primary && {
                destinyMembershipId: primary.destinyMembershipId,
                destinyMembershipType: primary.destinyMembershipType
            }
        }
    }

    private async primaryOf(account: DestinyAccount): Promise<DestinyAccount | null> {
        if (account.isPrimary) return account
        if (account.bungieMembershipId === null) return null
        return this.store.findPrimaryOfBungieAccount(account.bungieMembershipId)
    }
}
