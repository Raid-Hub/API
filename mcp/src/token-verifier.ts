import type { JWTVerifyGetKey } from "jose"
import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify } from "jose"

const ACCESS_TOKEN_TYPE = "at+jwt"

type Options = {
    issuer: string
    /** The resource identifier tokens must be issued for, https://mcp.raidhub.io in production. */
    resource: string
    keys: JWTVerifyGetKey
}

export type VerifiedToken = { subject: string; scopes: string[] }

/** Verifies auth-service access tokens addressed to this server, and describes it for clients. */
export class McpTokenVerifier {
    readonly issuer: string
    readonly resource: string
    private readonly keys: JWTVerifyGetKey

    constructor(options: Options) {
        this.issuer = options.issuer
        this.resource = options.resource
        this.keys = options.keys
    }

    /** Null when AUTH_JWKS_URL and AUTH_ISSUER are unset; setting only one is a boot error. */
    static fromEnv(env: Record<string, string | undefined> = process.env): McpTokenVerifier | null {
        const jwksUrl = env.AUTH_JWKS_URL
        const issuer = env.AUTH_ISSUER
        if (!jwksUrl && !issuer) return null
        if (!jwksUrl || !issuer)
            throw new Error("AUTH_JWKS_URL and AUTH_ISSUER must be set together")

        return new McpTokenVerifier({
            issuer,
            resource: env.MCP_RESOURCE_URL ?? "https://mcp.raidhub.io",
            keys: createRemoteJWKSet(new URL(jwksUrl))
        })
    }

    /** True for a bearer value that is an auth-service access token rather than an API key. */
    static isAccessToken(bearer: string): boolean {
        try {
            return decodeProtectedHeader(bearer).typ?.toLowerCase() === ACCESS_TOKEN_TYPE
        } catch {
            return false
        }
    }

    /** RFC 9728 document: where clients learn which authorization server to use. */
    metadata() {
        return {
            resource: this.resource,
            authorization_servers: [this.issuer],
            scopes_supported: ["raidhub:read", "raidhub:player"],
            bearer_methods_supported: ["header"]
        }
    }

    /** Where `metadata()` is served for the MCP endpoint, for the WWW-Authenticate challenge. */
    metadataUrl(): string {
        return new URL("/.well-known/oauth-protected-resource/mcp", this.resource).toString()
    }

    async verify(token: string): Promise<VerifiedToken | null> {
        try {
            const kid = decodeProtectedHeader(token).kid
            if (!kid) return null

            const { payload } = await jwtVerify(token, this.keys, {
                issuer: this.issuer,
                audience: this.resource,
                algorithms: ["ES256"],
                typ: ACCESS_TOKEN_TYPE,
                clockTolerance: 5
            })
            if (typeof payload.sub !== "string") return null
            const scope = typeof payload.scope === "string" ? payload.scope : ""
            return { subject: payload.sub, scopes: scope.split(" ").filter(Boolean) }
        } catch {
            return null
        }
    }
}
