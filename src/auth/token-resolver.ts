import type { IncomingHttpHeaders } from "http"
import { decodeProtectedHeader } from "jose"
import jwt from "jsonwebtoken"
import type { AuthContext, AuthScope } from "./auth-context"
import { ACCESS_TOKEN_TYPE, AuthServiceTokenVerifier } from "./auth-service-verifier"
import { zJWTAuthFormat } from "./jwt"

const BEARER_AUTH_SCHEME = "Bearer"

/**
 * Turns an Authorization header into the caller's AuthContext. Tokens typed at+jwt are checked
 * against the auth service's keys; every other bearer token is the legacy shared-secret JWT.
 */
export class AuthTokenResolver {
    constructor(private readonly serviceVerifier: AuthServiceTokenVerifier | null) {}

    static fromEnv(): AuthTokenResolver {
        return new AuthTokenResolver(AuthServiceTokenVerifier.fromEnv())
    }

    async resolve(headers: IncomingHttpHeaders): Promise<AuthContext | undefined> {
        const token = AuthTokenResolver.bearerToken(headers)
        if (!token) return undefined

        if (AuthTokenResolver.isServiceToken(token)) {
            if (!this.serviceVerifier) return undefined
            const result = await this.serviceVerifier.verify(token)
            return result.ok ? result.auth : undefined
        }

        return AuthTokenResolver.legacyContext(token)
    }

    private static bearerToken(headers: IncomingHttpHeaders): string | null {
        const raw = headers.authorization
        const value: string | undefined = Array.isArray(raw) ? raw[0] : raw
        if (!value) return null
        const [scheme, token] = value.trim().split(" ")
        if (scheme !== BEARER_AUTH_SCHEME) return null
        return token || null
    }

    private static isServiceToken(token: string): boolean {
        try {
            return decodeProtectedHeader(token).typ?.toLowerCase() === ACCESS_TOKEN_TYPE
        } catch {
            return false
        }
    }

    private static legacyContext(token: string): AuthContext | undefined {
        try {
            const claims = zJWTAuthFormat.parse(jwt.verify(token, process.env.JWT_SECRET))
            const scopes: AuthScope[] = ["public:read", "player:private", "keys:manage"]
            if (claims.isAdmin) scopes.push("admin:*")
            return {
                isAdmin: claims.isAdmin,
                bungieMembershipId: claims.bungieMembershipId,
                bungieMembershipIds: [claims.bungieMembershipId],
                destinyMembershipIds: claims.destinyMembershipIds,
                scopes
            }
        } catch {
            return undefined
        }
    }
}
