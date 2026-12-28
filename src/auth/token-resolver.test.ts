import { beforeAll, describe, expect, test } from "bun:test"
import type { JWK } from "jose"
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose"
import { adminProtected } from "./admin"
import { AuthServiceTokenVerifier } from "./auth-service-verifier"
import { generateJWT } from "./jwt"
import { canAccessProtectedResource } from "./protected-resource"
import { AuthTokenResolver } from "./token-resolver"

const ISSUER = "https://auth.raidhub.io"
const AUDIENCE = "https://api.raidhub.io"
const KID = "key-1"
const CLIENT_ID = "rhk_7c15e506-b62d-4c21-8b3a-521591bdf4bf"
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
    subject?: string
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
        .setSubject(options.subject ?? "prf_0b9a3f6e-6c1e-4b0e-9d54-2f0b1f0f6a11")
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

    test("the scope set the website requests gives admin:* to an ADMIN and not to a USER, whatever else the token holds", async () => {
        const scope = "raidhub:read raidhub:player raidhub:admin"
        const admin = await resolverWithAuthService().resolve(
            bearer(await mint({ claims: { scope, role: "ADMIN" } }))
        )
        expect(admin?.isAdmin).toBe(true)
        expect(admin?.scopes).toContain("admin:*")

        const user = await resolverWithAuthService().resolve(
            bearer(await mint({ claims: { scope, role: "USER" } }))
        )
        expect(user?.isAdmin).toBe(false)
        expect(user?.scopes).not.toContain("admin:*")
    })

    test("tokens are ignored entirely while the auth service is not configured", async () => {
        expect(await new AuthTokenResolver(null).resolve(bearer(await mint()))).toBeUndefined()
    })
})

describe("client-credential tokens", () => {
    const client = (scope: string, extra: Record<string, unknown> = {}) =>
        mint({
            subject: CLIENT_ID,
            claims: {
                scope,
                client_id: CLIENT_ID,
                role: undefined,
                bungieMembershipIds: undefined,
                destinyMembershipIds: undefined,
                ...extra
            }
        })

    test("a client with the admin scope is an administrator without a role or a person", async () => {
        const auth = await resolverWithAuthService().resolve(bearer(await client("raidhub:admin")))

        expect(auth).toMatchObject({ isAdmin: true, clientId: CLIENT_ID })
        expect(auth?.profileId).toBeUndefined()
        expect(auth?.scopes).toContain("admin:*")
    })

    test("an admin client passes the admin route guard", async () => {
        const auth = await resolverWithAuthService().resolve(bearer(await client("raidhub:admin")))
        let allowed = false
        adminProtected(
            { auth } as unknown as Parameters<typeof adminProtected>[0],
            {} as Parameters<typeof adminProtected>[1],
            () => {
                allowed = true
            }
        )
        expect(allowed).toBe(true)
    })

    test("a client without the admin scope is not an administrator", async () => {
        const auth = await resolverWithAuthService().resolve(bearer(await client("raidhub:read")))
        expect(auth?.isAdmin).toBe(false)
    })

    test("a client never opens private players, whatever accounts it claims", async () => {
        const token = await client("raidhub:read raidhub:player", {
            destinyMembershipIds: ["4611686018400000001"]
        })
        const auth = await resolverWithAuthService().resolve(bearer(token))
        expect(await canAccessProtectedResource("4611686018400000001", auth)).toBe(false)
    })

    test("a client token with the bot scope is a Discord bot, so the bot can reach bot-only routes", async () => {
        const auth = await resolverWithAuthService().resolve(
            bearer(await client("raidhub:read raidhub:bot"))
        )
        expect(auth?.scopes).toContain("bot:discord")
        expect(auth?.clientId).toBe(CLIENT_ID)
    })

    test("a subject with the old client_ prefix is refused, since the auth service issues rhk_ ids", async () => {
        const token = await mint({
            subject: "client_admin-tool",
            claims: { scope: "raidhub:admin", role: undefined }
        })
        expect(await resolverWithAuthService().resolve(bearer(token))).toBeUndefined()
    })

    test("a person's token cannot pass as a client by carrying an rhk_ subject", async () => {
        const token = await mint({
            subject: CLIENT_ID,
            claims: { scope: "raidhub:admin", role: "ADMIN" }
        })
        expect(await resolverWithAuthService().resolve(bearer(token))).toBeUndefined()
    })

    test("a client token whose client_id differs from its subject is refused", async () => {
        const token = await client("raidhub:admin", { client_id: "rhk_other" })
        expect(await resolverWithAuthService().resolve(bearer(token))).toBeUndefined()
    })

    test("a person token cannot claim the bot scope", async () => {
        const token = await mint({ claims: { scope: "raidhub:read raidhub:bot" } })
        const auth = await resolverWithAuthService().resolve(bearer(token))
        expect(auth?.scopes).not.toContain("bot:discord")
    })

    test("a subject that is neither a profile nor a client is refused", async () => {
        const token = await mint({ subject: "user_123" })
        expect(await resolverWithAuthService().resolve(bearer(token))).toBeUndefined()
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

describe("key management permission", () => {
    const scopesFor = async (token: string) =>
        (await resolverWithAuthService().resolve(bearer(token)))?.scopes

    test("comes from raidhub:keys, not from the other person scopes", async () => {
        expect(await scopesFor(await mint({ claims: { scope: "raidhub:keys" } }))).toContain(
            "keys:manage"
        )
        expect(await scopesFor(await mint())).not.toContain("keys:manage")
    })

    test("is never given to a client, which has no person whose keys it could manage", async () => {
        const token = await mint({
            subject: CLIENT_ID,
            claims: {
                scope: "raidhub:keys",
                client_id: CLIENT_ID,
                role: undefined,
                bungieMembershipIds: undefined,
                destinyMembershipIds: undefined
            }
        })
        expect(await scopesFor(token)).not.toContain("keys:manage")
    })

    test("stays with legacy website tokens, so the site's key page keeps working", async () => {
        const token = generateJWT(
            { isAdmin: false, bungieMembershipId: "77", destinyMembershipIds: [] },
            600
        )
        expect(await scopesFor(token)).toContain("keys:manage")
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
