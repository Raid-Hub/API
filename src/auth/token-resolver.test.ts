import { beforeAll, describe, expect, test } from "bun:test"
import type { JWK } from "jose"
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose"
import { AuthServiceTokenVerifier } from "./auth-service-verifier"
import { generateJWT } from "./jwt"
import { canAccessProtectedResource } from "./protected-resource"
import { AuthTokenResolver } from "./token-resolver"

const ISSUER = "https://auth.raidhub.io"
const AUDIENCE = "https://api.raidhub.io"
const KID = "key-1"
const LEGACY_ACCOUNT = "4611686018400000009"

type Key = Awaited<ReturnType<typeof generateKeyPair>>["privateKey"]

let signingKey: Key
let strangerKey: Key
let publicJwk: JWK

beforeAll(async () => {
    const pair = await generateKeyPair("ES256")
    signingKey = pair.privateKey
    publicJwk = { ...(await exportJWK(pair.publicKey)), kid: KID, alg: "ES256", use: "sig" }
    strangerKey = (await generateKeyPair("ES256")).privateKey
})

type TokenOptions = {
    key?: Key
    kid?: string | null
    typ?: string
    issuer?: string
    audience?: string
    expiresIn?: string | number
    claims?: Record<string, unknown>
}

const mint = (options: TokenOptions = {}) => {
    const kid = options.kid === null ? undefined : options.kid ?? KID
    return new SignJWT({
        scope: "raidhub:read raidhub:player",
        role: "USER",
        bungieMembershipIds: ["1001"],
        destinyMembershipIds: ["4611686018400000001", "4611686018400000002"],
        ...options.claims
    })
        .setProtectedHeader({ alg: "ES256", typ: options.typ ?? "at+jwt", ...(kid ? { kid } : {}) })
        .setSubject("prf_0b9a3f6e-6c1e-4b0e-9d54-2f0b1f0f6a11")
        .setIssuer(options.issuer ?? ISSUER)
        .setAudience(options.audience ?? AUDIENCE)
        .setIssuedAt()
        .setExpirationTime(options.expiresIn ?? "10m")
        .sign(options.key ?? signingKey)
}

const resolverWithAuthService = () =>
    new AuthTokenResolver(
        new AuthServiceTokenVerifier({
            issuer: ISSUER,
            audience: AUDIENCE,
            keys: createLocalJWKSet({ keys: [publicJwk] })
        })
    )

const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

describe("auth service tokens", () => {
    test("a valid token resolves to the person's profile and linked accounts", async () => {
        const auth = await resolverWithAuthService().resolve(bearer(await mint()))

        expect(auth).toMatchObject({
            isAdmin: false,
            profileId: "prf_0b9a3f6e-6c1e-4b0e-9d54-2f0b1f0f6a11",
            bungieMembershipId: "1001",
            destinyMembershipIds: ["4611686018400000001", "4611686018400000002"]
        })
        expect(auth?.scopes).toEqual(["public:read", "player:private"])
    })

    test("an expired token is refused so a stolen token stops working", async () => {
        const token = await mint({ expiresIn: Math.floor(Date.now() / 1000) - 3600 })
        expect(await resolverWithAuthService().resolve(bearer(token))).toBeUndefined()
    })

    test("a token without an exp claim is refused so a token can never be valid forever", async () => {
        const token = await new SignJWT({
            scope: "raidhub:read",
            role: "USER",
            bungieMembershipIds: ["1001"],
            destinyMembershipIds: []
        })
            .setProtectedHeader({ alg: "ES256", typ: "at+jwt", kid: KID })
            .setSubject("prf_0b9a3f6e-6c1e-4b0e-9d54-2f0b1f0f6a11")
            .setIssuer(ISSUER)
            .setAudience(AUDIENCE)
            .setIssuedAt()
            .sign(signingKey)
        expect(await resolverWithAuthService().resolve(bearer(token))).toBeUndefined()
    })

    test("a token for another audience is refused so the MCP server's token cannot call the API", async () => {
        const token = await mint({ audience: "https://mcp.raidhub.io" })
        expect(await resolverWithAuthService().resolve(bearer(token))).toBeUndefined()
    })

    test("a token from another issuer is refused", async () => {
        const token = await mint({ issuer: "https://auth.example.com" })
        expect(await resolverWithAuthService().resolve(bearer(token))).toBeUndefined()
    })

    test("a token signed by an unknown key is refused", async () => {
        const token = await mint({ key: strangerKey })
        expect(await resolverWithAuthService().resolve(bearer(token))).toBeUndefined()
    })

    test("a token without a kid is refused", async () => {
        const verifier = new AuthServiceTokenVerifier({
            issuer: ISSUER,
            audience: AUDIENCE,
            keys: createLocalJWKSet({ keys: [publicJwk] })
        })
        const result = await verifier.verify(await mint({ kid: null }))
        expect(result).toEqual({ ok: false, reason: "missing_kid" })
    })

    test("a token tampered after signing is refused", async () => {
        const [header, , signature] = (await mint()).split(".")
        const forged = Buffer.from(
            JSON.stringify({ sub: "prf_other", scope: "raidhub:admin", role: "ADMIN" })
        ).toString("base64url")
        expect(
            await resolverWithAuthService().resolve(bearer(`${header}.${forged}.${signature}`))
        ).toBeUndefined()
    })

    test("a USER role cannot become admin by carrying the admin scope", async () => {
        const token = await mint({ claims: { scope: "raidhub:read raidhub:admin", role: "USER" } })
        const auth = await resolverWithAuthService().resolve(bearer(token))
        expect(auth?.isAdmin).toBe(false)
        expect(auth?.scopes).not.toContain("admin:*")
    })

    test("an ADMIN with the admin scope is an administrator", async () => {
        const token = await mint({ claims: { scope: "raidhub:admin", role: "ADMIN" } })
        const auth = await resolverWithAuthService().resolve(bearer(token))
        expect(auth?.isAdmin).toBe(true)
    })

    test("tokens are ignored entirely while the auth service is not configured", async () => {
        expect(await new AuthTokenResolver(null).resolve(bearer(await mint()))).toBeUndefined()
    })
})

describe("access to a private player", () => {
    const own = "4611686018400000001"

    test("a token with raidhub:player opens the person's own Destiny accounts and no others", async () => {
        const auth = await resolverWithAuthService().resolve(bearer(await mint()))
        expect(await canAccessProtectedResource(own, auth)).toBe(true)
        expect(await canAccessProtectedResource("4611686018499999999", auth)).toBe(false)
    })

    test("a token without raidhub:player does not open private players even for its own accounts", async () => {
        const token = await mint({ claims: { scope: "raidhub:read" } })
        const auth = await resolverWithAuthService().resolve(bearer(token))
        expect(await canAccessProtectedResource(own, auth)).toBe(false)
    })
})

describe("configuration", () => {
    test("the auth service is off when neither variable is set", () => {
        expect(AuthServiceTokenVerifier.fromEnv({})).toBeNull()
    })

    test("setting only one variable fails at boot instead of accepting any issuer", () => {
        expect(() => AuthServiceTokenVerifier.fromEnv({ AUTH_ISSUER: ISSUER })).toThrow()
        expect(() =>
            AuthServiceTokenVerifier.fromEnv({ AUTH_JWKS_URL: `${ISSUER}/.well-known/jwks.json` })
        ).toThrow()
    })
})

describe("legacy tokens alongside the auth service", () => {
    test("a shared-secret user token still resolves", async () => {
        const token = generateJWT(
            { isAdmin: false, bungieMembershipId: "77", destinyMembershipIds: [LEGACY_ACCOUNT] },
            600
        )
        const auth = await resolverWithAuthService().resolve(bearer(token))

        expect(auth).toMatchObject({ isAdmin: false, bungieMembershipId: "77" })
        expect(await canAccessProtectedResource(LEGACY_ACCOUNT, auth)).toBe(true)
    })

    test("a shared-secret admin token still resolves when the auth service is off", async () => {
        const token = generateJWT(
            { isAdmin: true, bungieMembershipId: "78", destinyMembershipIds: [] },
            600
        )
        expect((await new AuthTokenResolver(null).resolve(bearer(token)))?.isAdmin).toBe(true)
    })
})
