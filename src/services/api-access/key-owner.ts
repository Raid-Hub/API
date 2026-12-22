import type { AuthContext } from "@/auth/auth-context"

/**
 * Who owns a self-serve consumer. A profile token owns by profile id and may also claim a legacy
 * consumer keyed by one of its linked Bungie accounts; a legacy token owns by Bungie id alone.
 */
export type KeyOwner =
    | { kind: "profile"; profileId: string; bungieMembershipIds: string[] }
    | { kind: "legacy"; bungieMembershipId: string }

export class KeyOwners {
    /** Null when the caller has neither a profile nor a Bungie account, so owns no keys. */
    static fromAuth(auth: AuthContext | undefined): KeyOwner | null {
        if (!auth) return null
        if (auth.profileId) {
            return {
                kind: "profile",
                profileId: auth.profileId,
                bungieMembershipIds: auth.bungieMembershipIds
            }
        }
        if (auth.bungieMembershipId) {
            return { kind: "legacy", bungieMembershipId: auth.bungieMembershipId }
        }
        return null
    }

    /** Stable text for serialising concurrent work on one owner. */
    static lockKey(owner: KeyOwner): string {
        return owner.kind === "profile" ? owner.profileId : owner.bungieMembershipId
    }
}
