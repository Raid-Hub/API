import { httpAuthTokenRejections } from "@/integrations/prometheus/metrics"
import type { JWTVerifyGetKey } from "jose"
import { createRemoteJWKSet, decodeProtectedHeader, errors, jwtVerify } from "jose"
import { z } from "zod"
import type { AuthContext, AuthScope } from "./auth-context"

export const ACCESS_TOKEN_TYPE = "at+jwt"
const DEFAULT_AUDIENCE = "https://api.raidhub.io"

export type TokenRejection =
    | "malformed"
    | "missing_kid"
    | "wrong_type"
    | "expired"
    | "bad_issuer"
    | "bad_audience"
    | "bad_signature"
    | "unknown_key"
    | "keys_unavailable"
    | "bad_claims"

export type TokenVerification =
    | { ok: true; auth: AuthContext }
    | { ok: false; reason: TokenRejection }

const zProfileClaims = z.object({
    sub: z.string().regex(/^prf_/),
    scope: z.string(),
    role: z.enum(["USER", "ADMIN"]),
    bungieMembershipIds: z.array(z.string()),
    destinyMembershipIds: z.array(z.string())
})

const zClientClaims = z
    .object({
        sub: z.string().regex(/^rhk_/),
        client_id: z.string(),
        scope: z.string(),
        role: z.undefined(),
        bungieMembershipIds: z.undefined(),
        destinyMembershipIds: z.undefined()
    })
    .refine(claims => claims.client_id === claims.sub)

const zAccessTokenClaims = z.union([zProfileClaims, zClientClaims])

type AccessTokenClaims = z.infer<typeof zAccessTokenClaims>

type VerifierOptions = {
    issuer: string
    audience: string
    keys: JWTVerifyGetKey
}

/**
 * Verifies access tokens issued by the auth service against its published signing keys. The
 * audience is fixed per instance so a token minted for another resource server is refused.
 */
export class AuthServiceTokenVerifier {
    private readonly issuer: string
    private readonly audience: string
    private readonly keys: JWTVerifyGetKey

    constructor(options: VerifierOptions) {
        this.issuer = options.issuer
        this.audience = options.audience
        this.keys = options.keys
    }

    /** Returns null when AUTH_JWKS_URL and AUTH_ISSUER are both unset. Setting only one is a boot error. */
    static fromEnv(
        env: Record<string, string | undefined> = process.env
    ): AuthServiceTokenVerifier | null {
        const jwksUrl = env.AUTH_JWKS_URL
        const issuer = env.AUTH_ISSUER
        if (!jwksUrl && !issuer) return null
        if (!jwksUrl || !issuer) {
            throw new Error("AUTH_JWKS_URL and AUTH_ISSUER must be set together")
        }

        return new AuthServiceTokenVerifier({
            issuer,
            audience: env.AUTH_AUDIENCE || DEFAULT_AUDIENCE,
            keys: createRemoteJWKSet(new URL(jwksUrl))
        })
    }

    async verify(token: string): Promise<TokenVerification> {
        const result = await this.check(token)
        if (!result.ok) httpAuthTokenRejections.labels(result.reason).inc()
        return result
    }

    private async check(token: string): Promise<TokenVerification> {
        let kid: string | undefined
        try {
            kid = decodeProtectedHeader(token).kid
        } catch {
            return { ok: false, reason: "malformed" }
        }
        if (!kid) return { ok: false, reason: "missing_kid" }

        let payload: unknown
        try {
            const verified = await jwtVerify(token, this.keys, {
                issuer: this.issuer,
                audience: this.audience,
                algorithms: ["ES256"],
                typ: ACCESS_TOKEN_TYPE,
                requiredClaims: ["exp"],
                clockTolerance: 5
            })
            payload = verified.payload
        } catch (err) {
            return { ok: false, reason: AuthServiceTokenVerifier.classify(err) }
        }

        const claims = zAccessTokenClaims.safeParse(payload)
        if (!claims.success) return { ok: false, reason: "bad_claims" }

        return { ok: true, auth: AuthServiceTokenVerifier.toContext(claims.data) }
    }

    private static classify(err: unknown): TokenRejection {
        if (err instanceof errors.JWTExpired) return "expired"
        if (err instanceof errors.JWTClaimValidationFailed) {
            if (err.claim === "iss") return "bad_issuer"
            if (err.claim === "aud") return "bad_audience"
            if (err.claim === "typ") return "wrong_type"
            return "bad_claims"
        }
        if (err instanceof errors.JWSSignatureVerificationFailed) return "bad_signature"
        if (err instanceof errors.JWKSNoMatchingKey) return "unknown_key"
        if (err instanceof errors.JOSEAlgNotAllowed) return "bad_signature"
        if (err instanceof errors.JWSInvalid || err instanceof errors.JWTInvalid) return "malformed"
        return "keys_unavailable"
    }

    private static toContext(claims: AccessTokenClaims): AuthContext {
        const granted = new Set(claims.scope.split(" "))

        if (claims.role !== undefined) {
            const scopes: AuthScope[] = []
            if (granted.has("raidhub:read")) scopes.push("public:read")
            if (granted.has("raidhub:player")) scopes.push("player:private")
            if (granted.has("raidhub:keys")) scopes.push("keys:manage")

            // The role claim must agree with the scope so a mis-scoped token cannot elevate a USER.
            const isAdmin = granted.has("raidhub:admin") && claims.role === "ADMIN"
            if (isAdmin) scopes.push("admin:*")

            return {
                isAdmin,
                bungieMembershipId: claims.bungieMembershipIds[0],
                bungieMembershipIds: claims.bungieMembershipIds,
                destinyMembershipIds: claims.destinyMembershipIds,
                profileId: claims.sub,
                scopes
            }
        }

        // A client acts for no person, so it never gets player:private; admin and bot access are
        // granted by scope alone because a client has no role.
        const scopes: AuthScope[] = []
        if (granted.has("raidhub:read")) scopes.push("public:read")
        if (granted.has("raidhub:admin")) scopes.push("admin:*")
        if (granted.has("raidhub:bot")) scopes.push("bot:discord")

        return {
            isAdmin: granted.has("raidhub:admin"),
            bungieMembershipIds: [],
            destinyMembershipIds: [],
            clientId: claims.sub,
            scopes
        }
    }
}
