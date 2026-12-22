export const AUTH_SCOPES = ["public:read", "player:private", "admin:*"] as const

export type AuthScope = (typeof AUTH_SCOPES)[number]

/** Who is calling, as resolved from a verified bearer token. */
export type AuthContext = {
    isAdmin: boolean
    /** Absent for callers that are not a person with a linked Bungie account. */
    bungieMembershipId?: string
    destinyMembershipIds: string[]
    /** Present only for tokens issued by the auth service. */
    profileId?: string
    scopes: readonly AuthScope[]
}
