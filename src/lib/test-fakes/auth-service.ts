import { exportJWK, generateKeyPair, SignJWT } from "jose"

const ISSUER = "https://auth.raidhub.invalid"
const JWKS_URL = `${ISSUER}/.well-known/jwks.json`
const KID = "test-key"

const keyPair = generateKeyPair("ES256")

/** Points the API at a fake auth service and serves its signing keys. */
export const installAuthServiceFake = () => {
    process.env.AUTH_ISSUER = ISSUER
    process.env.AUTH_JWKS_URL = JWKS_URL
    delete process.env.AUTH_AUDIENCE

    const realFetch = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : input.toString())
        if (url.href !== JWKS_URL) return realFetch(input, init)
        const jwk = await exportJWK((await keyPair).publicKey)
        return Response.json({ keys: [{ ...jwk, kid: KID, alg: "ES256", use: "sig" }] })
    }) as typeof fetch
}

/** A person's access token as the auth service would issue it, holding exactly the given scope. */
export const authServiceToken = async (person: { bungieMembershipId: string; scope: string }) =>
    new SignJWT({
        scope: person.scope,
        role: "USER",
        bungieMembershipIds: [person.bungieMembershipId],
        destinyMembershipIds: []
    })
        .setProtectedHeader({ alg: "ES256", typ: "at+jwt", kid: KID })
        .setSubject(`prf_${person.bungieMembershipId}`)
        .setIssuer(ISSUER)
        .setAudience("https://api.raidhub.io")
        .setIssuedAt()
        .setExpirationTime("10m")
        .sign((await keyPair).privateKey)
