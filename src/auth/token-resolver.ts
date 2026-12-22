import type { IncomingHttpHeaders } from "http"
import { decodeProtectedHeader } from "jose"
import type { AuthContext } from "./auth-context"
import { ACCESS_TOKEN_TYPE, AuthServiceTokenVerifier } from "./auth-service-verifier"

const BEARER_AUTH_SCHEME = "Bearer"

/** Turns an Authorization header into the caller's AuthContext from an auth-service access token. */
export class AuthTokenResolver {
    constructor(private readonly serviceVerifier: AuthServiceTokenVerifier | null) {}

    static fromEnv(): AuthTokenResolver {
        return new AuthTokenResolver(AuthServiceTokenVerifier.fromEnv())
    }

    async resolve(headers: IncomingHttpHeaders): Promise<AuthContext | undefined> {
        const token = AuthTokenResolver.bearerToken(headers)
        if (!token) return undefined

        if (!this.serviceVerifier || !AuthTokenResolver.isServiceToken(token)) return undefined

        const result = await this.serviceVerifier.verify(token)
        return result.ok ? result.auth : undefined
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
}
