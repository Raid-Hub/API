import type { AuthContext } from "@/auth/auth-context"

/** A signed-in person acting on site data, which is keyed by Bungie membership id. */
export class SiteActor {
    private constructor(
        /** The Bungie account new records are filed under. */
        readonly bungieMembershipId: bigint,
        /** Every Bungie account the person linked, so records from any of them stay theirs. */
        readonly bungieMembershipIds: readonly bigint[]
    ) {}

    /** Null for callers with no Bungie account, such as API keys and client-credential tokens. */
    static fromAuth(auth: AuthContext | undefined): SiteActor | null {
        if (!auth?.bungieMembershipId) return null
        const linked = new Set([auth.bungieMembershipId, ...auth.bungieMembershipIds])
        return new SiteActor(BigInt(auth.bungieMembershipId), [...linked].map(BigInt))
    }

    owns(ownerBungieMembershipId: bigint): boolean {
        return this.bungieMembershipIds.includes(ownerBungieMembershipId)
    }
}
