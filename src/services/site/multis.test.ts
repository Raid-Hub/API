import { FakeMultiStore } from "@/lib/test-fakes/multi-store"
import { describe, expect, test } from "bun:test"
import { MAX_MULTI_INSTANCES, MultisService } from "./multis"
import { SiteActor } from "./site-actor"

const actor = (...ids: string[]) =>
    SiteActor.fromAuth({
        isAdmin: false,
        bungieMembershipId: ids[0],
        bungieMembershipIds: ids,
        destinyMembershipIds: [],
        scopes: []
    })!

const instances = (count: number, from = 1) =>
    Array.from({ length: count }, (_, i) => BigInt(from + i))

const setup = () => {
    let counter = 0
    return new MultisService(new FakeMultiStore(), () => `ID${++counter}`)
}

describe("creating a multi", () => {
    test("a multi needs at least two distinct instances, so duplicates cannot pad it out", async () => {
        const service = setup()

        expect(await service.create(actor("1"), "dupes", [5n, 5n, 5n])).toEqual({
            outcome: "size",
            count: 1
        })
    })

    test("a multi larger than the cap is refused", async () => {
        const service = setup()

        const result = await service.create(actor("1"), "huge", instances(MAX_MULTI_INSTANCES + 1))

        expect(result.outcome).toBe("size")
    })

    test("the creator is the owner and sees it as theirs, while anonymous viewers do not", async () => {
        const service = setup()
        const created = await service.create(actor("1"), "mine", instances(3))
        if (created.outcome !== "created") throw new Error("setup")

        expect((await service.get(created.multi.id, actor("1")))?.ownedByCaller).toBe(true)
        expect((await service.get(created.multi.id, actor("2")))?.ownedByCaller).toBe(false)
        expect((await service.get(created.multi.id, null))?.ownedByCaller).toBe(false)
    })

    test("a multi never exposes its owner's Bungie id to public readers", async () => {
        const service = setup()
        const created = await service.create(actor("1"), "mine", instances(2))
        if (created.outcome !== "created") throw new Error("setup")

        expect(
            JSON.stringify(await service.get(created.multi.id, null), (_, v) =>
                typeof v === "bigint" ? String(v) : v
            )
        ).not.toContain("ownerBungieMembershipId")
    })

    test("an unknown id is absent", async () => {
        expect(await setup().get("nope", null)).toBeNull()
    })
})

describe("editing a multi", () => {
    const created = async (service: MultisService, owner = actor("1")) => {
        const result = await service.create(owner, "set", instances(3))
        if (result.outcome !== "created") throw new Error("setup")
        return result.multi.id
    }

    test("someone else's multi cannot be edited", async () => {
        const service = setup()
        const id = await created(service)

        expect(await service.update(actor("2"), id, { name: "hijack" })).toEqual({
            outcome: "forbidden"
        })
        expect((await service.get(id, null))?.name).toBe("set")
    })

    test("an unknown multi is reported missing before ownership is considered", async () => {
        expect(await setup().update(actor("2"), "nope", { name: "x" })).toEqual({
            outcome: "not_found"
        })
    })

    test("a person who linked a second Bungie account can still edit what the first one created", async () => {
        const service = setup()
        const id = await created(service, actor("1"))

        const result = await service.update(actor("2", "1"), id, { name: "renamed" })

        expect(result.outcome).toBe("updated")
    })

    test("adding and removing together are judged on the final set", async () => {
        const service = setup()
        const id = await created(service)

        const result = await service.update(actor("1"), id, {
            name: "set",
            remove: [1n, 2n],
            add: [10n, 11n]
        })

        expect(result.outcome === "updated" && result.multi.instanceIds).toEqual([3n, 10n, 11n])
    })

    test("removing down to one instance is refused and leaves the multi unchanged", async () => {
        const service = setup()
        const id = await created(service)

        const result = await service.update(actor("1"), id, { name: "set", remove: [1n, 2n] })

        expect(result).toEqual({ outcome: "size", count: 1 })
        expect((await service.get(id, null))?.instanceIds).toEqual([1n, 2n, 3n])
    })

    test("adding an instance already present does not count twice toward the cap", async () => {
        const service = setup()
        const id = await created(service)

        const result = await service.update(actor("1"), id, { name: "set", add: [1n, 2n, 3n] })

        expect(result.outcome === "updated" && result.multi.instanceIds).toEqual([1n, 2n, 3n])
    })

    test("growing past the cap is refused", async () => {
        const service = setup()
        const id = await created(service)

        const result = await service.update(actor("1"), id, {
            name: "set",
            add: instances(MAX_MULTI_INSTANCES, 100)
        })

        expect(result.outcome).toBe("size")
    })
})
