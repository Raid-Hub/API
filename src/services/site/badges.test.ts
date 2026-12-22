import { FakeBadgeStore } from "@/lib/test-fakes/badge-store"
import { FakeProfileDirectoryStore } from "@/lib/test-fakes/profile-directory-store"
import { describe, expect, test } from "bun:test"
import { BadgesService, type Badge } from "./badges"
import { ProfileDirectoryService } from "./profile-directory"

const founder: Badge = { id: "founder", name: "Founder", description: "Early", icon: "/f.png" }

const setup = async () => {
    const badgeStore = new FakeBadgeStore()
    const accounts = new FakeProfileDirectoryStore()
    await badgeStore.create(founder)
    accounts.seed({ destinyMembershipId: 1n, bungieMembershipId: 10n, isPrimary: true })
    accounts.seed({ destinyMembershipId: 2n, destinyMembershipType: 1, bungieMembershipId: 10n })
    accounts.seed({ destinyMembershipId: 3n })
    const service = new BadgesService(badgeStore, new ProfileDirectoryService(accounts))
    return { service }
}

describe("badge awards", () => {
    test("a badge awarded through one Destiny account shows on every account the person linked", async () => {
        const { service } = await setup()

        await service.award("founder", 1n)

        expect((await service.heldByAccount(2n))?.badges.map(b => b.id)).toEqual(["founder"])
    })

    test("awarding twice leaves one badge, so a retried admin click cannot duplicate it", async () => {
        const { service } = await setup()

        await service.award("founder", 1n)
        const second = await service.award("founder", 1n)

        expect(second.outcome === "changed" && second.holder.badges).toHaveLength(1)
    })

    test("revoking removes the badge from the person's other accounts too", async () => {
        const { service } = await setup()
        await service.award("founder", 1n)

        await service.revoke("founder", 2n)

        expect((await service.heldByAccount(1n))?.badges).toEqual([])
    })

    test("an unknown badge is refused without touching any account", async () => {
        const { service } = await setup()

        expect(await service.award("missing", 1n)).toEqual({ outcome: "badge_not_found" })
        expect((await service.heldByAccount(1n))?.badges).toEqual([])
    })

    test("an account RaidHub has no record of cannot receive a badge", async () => {
        const { service } = await setup()

        expect(await service.award("founder", 404n)).toEqual({ outcome: "profile_not_found" })
    })

    test("an account nobody signed in under cannot receive a badge, since badges follow the person", async () => {
        const { service } = await setup()

        expect(await service.award("founder", 3n)).toEqual({ outcome: "not_linked" })
    })
})

describe("reading a player's badges", () => {
    test("an account nobody signed in under shows no badges rather than being reported missing", async () => {
        const { service } = await setup()

        expect((await service.heldByAccount(3n))?.badges).toEqual([])
    })

    test("an account RaidHub has no record of is absent, so the caller can tell it from an empty one", async () => {
        const { service } = await setup()

        expect(await service.heldByAccount(404n)).toBeNull()
    })
})

describe("creating a badge", () => {
    test("a taken id is refused and the original badge is kept", async () => {
        const { service } = await setup()

        expect(await service.create({ ...founder, name: "Impostor" })).toBe(false)
        expect((await service.list())[0].name).toBe("Founder")
    })
})
