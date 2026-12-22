export const AUTH_SCOPES = ["public:read", "player:private", "admin:*"] as const

export type AuthScope = (typeof AUTH_SCOPES)[number]

/** Who is calling, as resolved from a verified bearer token. */
export type AuthContext = {
    isAdmin: boolean
    /** The first linked Bungie account; absent for callers with none. */
    bungieMembershipId?: string
    /** Every Bungie account the caller proved control of. */
    bungieMembershipIds: string[]
    destinyMembershipIds: string[]
    /** Present only for tokens issued by the auth service. */
    profileId?: string
    scopes: readonly AuthScope[]
}
