import type { JsonWebKey, KeyObject } from "crypto"
import { generateKeyPairSync, sign } from "crypto"

const KID = "test-key"
export const TEST_ISSUER = "https://auth.raidhub.io"
export const TEST_AUDIENCE = "https://api.raidhub.io"

export type TestTokenSubject = {
    isAdmin: boolean
    bungieMembershipId: string
    destinyMembershipIds: string[]
}

/**
 * Stands in for the auth service: serves a JWKS from a local port and signs access tokens with
 * the matching key, so the API verifies tokens exactly as it does in production.
 */
class TestAuthService {
    private readonly privateKey: KeyObject
    private readonly publicJwk: JsonWebKey
    // Held so the server is not garbage collected while tests run.
    private server: ReturnType<typeof Bun.serve> | null = null

    constructor() {
        const pair = generateKeyPairSync("ec", { namedCurve: "P-256" })
        this.privateKey = pair.privateKey
        this.publicJwk = pair.publicKey.export({ format: "jwk" })
    }

    start(): string {
        const jwks = JSON.stringify({
            keys: [{ ...this.publicJwk, kid: KID, alg: "ES256", use: "sig" }]
        })
        this.server = Bun.serve({
            port: 0,
            hostname: "127.0.0.1",
            fetch: () => new Response(jwks, { headers: { "Content-Type": "application/json" } })
        })
        return `http://127.0.0.1:${this.server.port}/.well-known/jwks.json`
    }

    profileIdFor(bungieMembershipId: string): string {
        return `prf_test-${bungieMembershipId}`
    }

    /** A person token for a profile that owns one Bungie account. */
    token(subject: TestTokenSubject, expiresInSeconds = 600): string {
        const scope = [
            "raidhub:read",
            "raidhub:player",
            ...(subject.isAdmin ? ["raidhub:admin"] : [])
        ]
        return this.sign({
            sub: this.profileIdFor(subject.bungieMembershipId),
            scope: scope.join(" "),
            role: subject.isAdmin ? "ADMIN" : "USER",
            bungieMembershipIds: [subject.bungieMembershipId],
            destinyMembershipIds: subject.destinyMembershipIds,
            expiresInSeconds
        })
    }

    private sign(claims: Record<string, unknown> & { expiresInSeconds: number }): string {
        const { expiresInSeconds, ...rest } = claims
        const now = Math.floor(Date.now() / 1000)
        const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")
        const unsigned = `${encode({ alg: "ES256", typ: "at+jwt", kid: KID })}.${encode({
            iss: TEST_ISSUER,
            aud: TEST_AUDIENCE,
            iat: now,
            exp: now + expiresInSeconds,
            ...rest
        })}`
        const signature = sign("sha256", Buffer.from(unsigned), {
            key: this.privateKey,
            dsaEncoding: "ieee-p1363"
        })
        return `${unsigned}.${signature.toString("base64url")}`
    }
}

export const testAuthService = new TestAuthService()
