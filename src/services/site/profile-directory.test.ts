import { FakeProfileDirectoryStore } from "@/lib/test-fakes/profile-directory-store"
import { describe, expect, test } from "bun:test"
import { ProfileDirectoryService, type PlayerLookup } from "./profile-directory"

const knownPlayers = new Map<bigint, number>([[900n, 2]])
const findPlayer: PlayerLookup = async id => {
    const membershipType = knownPlayers.get(id)
    return membershipType === undefined ? null : { membershipType }
}

const setup = () => {
    const store = new FakeProfileDirectoryStore()
    return { store, service: new ProfileDirectoryService(store, findPlayer) }
}

describe("profile lookup", () => {
    test("a vanity resolves to the person's primary account, not the account that holds the vanity", async () => {
        const { store, service } = setup()
        store.seed({ destinyMembershipId: 1n, bungieMembershipId: 10n, isPrimary: true })
        store.seed({
            destinyMembershipId: 2n,
            destinyMembershipType: 1,
            bungieMembershipId: 10n,
            vanity: "alt"
        })

        const profile = await service.byVanity("alt")

        expect(profile?.destinyMembershipId).toBe(2n)
        expect(profile?.primaryAccount).toEqual({
            destinyMembershipId: 1n,
            destinyMembershipType: 3
        })
    })

    test("an account that is itself primary names itself", async () => {
        const { store, service } = setup()
        store.seed({ destinyMembershipId: 1n, bungieMembershipId: 10n, isPrimary: true })

        expect((await service.byDestinyId(1n))?.primaryAccount?.destinyMembershipId).toBe(1n)
    })

    test("an account no one signed in under has no primary, rather than guessing one", async () => {
        const { store, service } = setup()
        store.seed({ destinyMembershipId: 5n, vanity: "ghost" })

        expect((await service.byVanity("ghost"))?.primaryAccount).toBeNull()
    })

    test("an account whose person has no primary account on record reports none", async () => {
        const { store, service } = setup()
        store.seed({ destinyMembershipId: 5n, bungieMembershipId: 50n })

        expect((await service.byDestinyId(5n))?.primaryAccount).toBeNull()
    })

    test("an unknown vanity or account is absent, not an empty profile", async () => {
        const { service } = setup()

        expect(await service.byVanity("nobody")).toBeNull()
        expect(await service.byDestinyId(404n)).toBeNull()
    })
})

describe("setting a vanity", () => {
    test("a player RaidHub has not seen cannot be given one", async () => {
        const { service } = setup()

        expect(await service.setVanity(404n, "ghost")).toEqual({ outcome: "player_not_found" })
    })

    test("a known player with no account row gets one, with the platform RaidHub has on record", async () => {
        const { service } = setup()

        const result = await service.setVanity(900n, "fresh")

        expect(result.outcome).toBe("set")
        if (result.outcome === "set") {
            expect(result.profile).toMatchObject({
                destinyMembershipId: 900n,
                destinyMembershipType: 2,
                vanity: "fresh"
            })
        }
    })

    test("an existing account is updated without needing the player to be known", async () => {
        const { store, service } = setup()
        store.seed({ destinyMembershipId: 7n, destinyMembershipType: 1 })

        const result = await service.setVanity(7n, "seven")

        expect(result.outcome).toBe("set")
        expect((await service.byVanity("seven"))?.destinyMembershipType).toBe(1)
    })

    test("a vanity held by another account is refused and left with its holder", async () => {
        const { store, service } = setup()
        store.seed({ destinyMembershipId: 1n, vanity: "taken" })
        store.seed({ destinyMembershipId: 2n })

        expect(await service.setVanity(2n, "taken")).toEqual({ outcome: "taken" })
        expect((await service.byVanity("taken"))?.destinyMembershipId).toBe(1n)
    })

    test("setting the vanity an account already holds succeeds, so a retried request is safe", async () => {
        const { store, service } = setup()
        store.seed({ destinyMembershipId: 1n, vanity: "mine" })

        expect((await service.setVanity(1n, "mine")).outcome).toBe("set")
    })

    test("changing an account's vanity frees the old one for someone else", async () => {
        const { store, service } = setup()
        store.seed({ destinyMembershipId: 1n, vanity: "old" })
        store.seed({ destinyMembershipId: 2n })

        await service.setVanity(1n, "new")

        expect((await service.setVanity(2n, "old")).outcome).toBe("set")
    })
})

describe("clearing a vanity", () => {
    test("removes the vanity and reports which account held it", async () => {
        const { store, service } = setup()
        store.seed({ destinyMembershipId: 1n, vanity: "gone" })

        const cleared = await service.clearVanity("gone")

        expect(cleared?.destinyMembershipId).toBe(1n)
        expect(await service.byVanity("gone")).toBeNull()
    })

    test("a vanity nobody holds is reported as absent so the caller can say so", async () => {
        const { service } = setup()

        expect(await service.clearVanity("nobody")).toBeNull()
    })
})

describe("listing vanities", () => {
    test("pages are ordered by vanity and skip accounts without one, so an admin never sees a gap or repeat", async () => {
        const { store, service } = setup()
        store.seed({ destinyMembershipId: 1n, vanity: "bravo" })
        store.seed({ destinyMembershipId: 2n })
        store.seed({ destinyMembershipId: 3n, vanity: "alpha" })
        store.seed({ destinyMembershipId: 4n, vanity: "charlie" })

        const first = await service.listWithVanity(1, 2)
        const second = await service.listWithVanity(2, 2)

        expect(first.map(p => p.vanity)).toEqual(["alpha", "bravo"])
        expect(second.map(p => p.vanity)).toEqual(["charlie"])
    })
})

describe("primary accounts for several Bungie accounts", () => {
    test("each person maps to their own primary and people without one are left out", async () => {
        const { store, service } = setup()
        store.seed({ destinyMembershipId: 1n, bungieMembershipId: 10n, isPrimary: true })
        store.seed({ destinyMembershipId: 2n, bungieMembershipId: 10n })
        store.seed({ destinyMembershipId: 3n, bungieMembershipId: 30n, isPrimary: true })
        store.seed({ destinyMembershipId: 4n, bungieMembershipId: 40n })

        const primaries = await service.primaryAccountsOf([10n, 30n, 40n])

        expect(primaries.get(10n)?.destinyMembershipId).toBe(1n)
        expect(primaries.get(30n)?.destinyMembershipId).toBe(3n)
        expect(primaries.has(40n)).toBe(false)
    })
})
