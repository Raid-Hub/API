import type { AuthContext } from "@/auth/auth-context"
import { FakeDeveloperKeyStore } from "@/lib/test-fakes/developer-key-store"
import { describe, expect, test } from "bun:test"
import { DeveloperKeysService, MAX_ACTIVE_KEYS_PER_OWNER } from "./developer-keys"
import { KeyOwners, type KeyOwner } from "./key-owner"

const profile = (profileId: string, bungieMembershipIds: string[] = []): KeyOwner => ({
    kind: "profile",
    profileId,
    bungieMembershipIds
})

const legacy = (bungieMembershipId: string): KeyOwner => ({ kind: "legacy", bungieMembershipId })

const setup = () => {
    const store = new FakeDeveloperKeyStore()
    return { store, service: new DeveloperKeysService(store) }
}

describe("who owns keys", () => {
    const auth = (overrides: Partial<AuthContext>): AuthContext => ({
        isAdmin: false,
        bungieMembershipIds: [],
        destinyMembershipIds: [],
        scopes: [],
        ...overrides
    })

    test("a profile token owns by profile id even when it also carries a Bungie id", () => {
        expect(
            KeyOwners.fromAuth(
                auth({ profileId: "prf_a", bungieMembershipId: "7", bungieMembershipIds: ["7"] })
            )
        ).toEqual({ kind: "profile", profileId: "prf_a", bungieMembershipIds: ["7"] })
    })

    test("a legacy token falls back to its Bungie id", () => {
        expect(KeyOwners.fromAuth(auth({ bungieMembershipId: "7" }))).toEqual(legacy("7"))
    })

    test("a caller with neither owns nothing, so cannot hold keys", () => {
        expect(KeyOwners.fromAuth(auth({}))).toBeNull()
        expect(KeyOwners.fromAuth(undefined)).toBeNull()
    })
})

describe("developer keys by profile", () => {
    test("two linked Bungie accounts share one consumer and one key limit", async () => {
        const { service, store } = setup()
        // The same person signs in with either Bungie account and gets the same profile owner.
        const owner = profile("prf_one", ["1", "2"])

        for (let i = 0; i < MAX_ACTIVE_KEYS_PER_OWNER; i++) {
            expect((await service.issue(owner, `k${i}`)).outcome).toBe("issued")
        }

        expect((await service.issue(owner, "one too many")).outcome).toBe("limit")
        expect(store.consumers).toHaveLength(1)
    })

    test("a profile adopts the consumer its Bungie account already had, keeping the old keys", async () => {
        const { service, store } = setup()
        const before = await service.issue(legacy("1"), "old key")
        expect(before.outcome).toBe("issued")

        const owner = profile("prf_one", ["1", "2"])
        expect((await service.list(owner)).map(k => k.name)).toEqual(["old key"])
        expect((await service.issue(owner, "new key")).outcome).toBe("issued")

        expect(store.consumers).toHaveLength(1)
        expect(store.consumers[0].profileId).toBe("prf_one")
        expect((await service.list(legacy("1"))).map(k => k.name).sort()).toEqual([
            "new key",
            "old key"
        ])
    })

    test("another profile cannot see or revoke a person's keys", async () => {
        const { service } = setup()
        const issued = await service.issue(profile("prf_one", ["1"]), "mine")
        if (issued.outcome !== "issued") throw new Error("expected a key")
        const stranger = profile("prf_two", ["9"])

        expect(await service.list(stranger)).toEqual([])
        expect(await service.revoke(stranger, issued.key.id)).toBe(false)
        expect(await service.revoke(profile("prf_one", ["1"]), issued.key.id)).toBe(true)
    })

    test("a suspended consumer cannot mint more keys", async () => {
        const { service, store } = setup()
        store.seedLegacyConsumer("1", "suspended")

        expect((await service.issue(profile("prf_one", ["1"]), "x")).outcome).toBe("suspended")
    })
})

describe("developer keys by legacy token", () => {
    test("a Bungie-keyed owner still gets one consumer and the same limit", async () => {
        const { service, store } = setup()

        for (let i = 0; i < MAX_ACTIVE_KEYS_PER_OWNER; i++) {
            await service.issue(legacy("5"), `k${i}`)
        }

        expect((await service.issue(legacy("5"), "extra")).outcome).toBe("limit")
        expect(store.consumers).toHaveLength(1)
    })
})
