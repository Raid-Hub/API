import { FakeProfileDirectoryStore } from "@/lib/test-fakes/profile-directory-store"
import { FakeReportStore } from "@/lib/test-fakes/report-store"
import { describe, expect, test } from "bun:test"
import { ProfileDirectoryService } from "./profile-directory"
import { MAX_REPORTS_PER_REPORTER_PER_INSTANCE, ReportsService } from "./reports"
import { SiteActor } from "./site-actor"

const actor = (bungieMembershipId: string) =>
    SiteActor.fromAuth({
        isAdmin: false,
        bungieMembershipId,
        bungieMembershipIds: [bungieMembershipId],
        destinyMembershipIds: [],
        scopes: []
    })!

const body = (
    overrides: { instanceId?: bigint; explanation?: string; players?: string[] } = {}
) => ({
    instanceId: 1_234_567_890n,
    categories: ["cheating"],
    heuristics: ["speed"],
    players: ["4611686018400000001"],
    explanation: "Cleared in an impossible time",
    isReporterInInstance: false,
    ...overrides
})

const setup = () => {
    const accounts = new FakeProfileDirectoryStore()
    accounts.seed({ destinyMembershipId: 77n, bungieMembershipId: 10n, isPrimary: true })
    return {
        service: new ReportsService(new FakeReportStore(), new ProfileDirectoryService(accounts))
    }
}

describe("submitting a report", () => {
    test("a reporter is capped per instance so one person cannot flood the review queue", async () => {
        const { service } = setup()
        const reporter = actor("10")

        for (let i = 0; i < MAX_REPORTS_PER_REPORTER_PER_INSTANCE; i++) {
            expect((await service.submit(reporter, body())).outcome).toBe("created")
        }

        expect((await service.submit(reporter, body())).outcome).toBe("limit")
    })

    test("the cap is per reporter and per instance, so others can still report the same instance", async () => {
        const { service } = setup()
        for (let i = 0; i < MAX_REPORTS_PER_REPORTER_PER_INSTANCE; i++) {
            await service.submit(actor("10"), body())
        }

        expect((await service.submit(actor("11"), body())).outcome).toBe("created")
        expect((await service.submit(actor("10"), body({ instanceId: 99n }))).outcome).toBe(
            "created"
        )
    })

    test("the stored report names the reporter's primary account so reviewers can find them", async () => {
        const { service } = setup()

        const result = await service.submit(actor("10"), body())

        expect(result.outcome === "created" && result.report.reporter.primaryAccount).toMatchObject(
            { destinyMembershipId: 77n }
        )
        expect(result.outcome === "created" && result.report.status).toBe("PENDING")
    })

    test("a reporter with no primary account on record still gets their report filed", async () => {
        const { service } = setup()

        const result = await service.submit(actor("11"), body())

        expect(result.outcome === "created" && result.report.reporter.primaryAccount).toBeNull()
    })
})

describe("closing reports", () => {
    test("a closed report records who closed it and cannot be closed again with a different verdict", async () => {
        const { service } = setup()
        const created = await service.submit(actor("10"), body())
        if (created.outcome !== "created") throw new Error("setup")
        const id = created.report.reportId

        const first = await service.close(id, "ACCEPTED", actor("99"))
        const second = await service.close(id, "REJECTED", actor("99"))

        expect(first.outcome === "closed" && first.report.closedByBungieMembershipId).toBe(99n)
        expect(second.outcome).toBe("already_closed")
        expect((await service.get(id))?.status).toBe("ACCEPTED")
    })

    test("a client-credential admin with no Bungie account can still close, recording no closer", async () => {
        const { service } = setup()
        const created = await service.submit(actor("10"), body())
        if (created.outcome !== "created") throw new Error("setup")

        const closed = await service.close(created.report.reportId, "REJECTED", null)

        expect(closed.outcome === "closed" && closed.report.closedByBungieMembershipId).toBeNull()
        expect(closed.outcome === "closed" && closed.report.closedAt).not.toBeNull()
    })

    test("closing a report that does not exist is reported as missing, not as already closed", async () => {
        const { service } = setup()

        expect((await service.close(404n, "ACCEPTED", null)).outcome).toBe("not_found")
    })

    test("closing by instance touches only that instance's pending reports", async () => {
        const { service } = setup()
        await service.submit(actor("10"), body({ instanceId: 1n }))
        await service.submit(actor("11"), body({ instanceId: 1n }))
        const other = await service.submit(actor("10"), body({ instanceId: 2n }))
        if (other.outcome !== "created") throw new Error("setup")

        const closed = await service.closePendingForInstance(1n, "ACCEPTED", null)

        expect(closed).toHaveLength(2)
        expect((await service.get(other.report.reportId))?.status).toBe("PENDING")
    })

    test("closing an instance with nothing pending returns nothing, so the caller can say so", async () => {
        const { service } = setup()
        const created = await service.submit(actor("10"), body({ instanceId: 1n }))
        if (created.outcome !== "created") throw new Error("setup")
        await service.close(created.report.reportId, "ACCEPTED", null)

        expect(await service.closePendingForInstance(1n, "REJECTED", null)).toEqual([])
    })
})

describe("reviewing reports", () => {
    test("text search matches players and explanations and the status filter narrows to the queue", async () => {
        const { service } = setup()
        const speed = await service.submit(actor("10"), body({ players: ["alpha"] }))
        await service.submit(
            actor("11"),
            body({ explanation: "Looks like a macro", players: ["beta"] })
        )
        if (speed.outcome !== "created") throw new Error("setup")
        await service.close(speed.report.reportId, "ACCEPTED", null)

        const base = { offset: 0, limit: 10, sort: "createdAt", sortOrder: "desc" } as const

        expect((await service.search({ ...base, text: "alpha" })).map(r => r.players)).toEqual([
            ["alpha"]
        ])
        expect((await service.search({ ...base, text: "macro" })).map(r => r.players)).toEqual([
            ["beta"]
        ])
        expect(await service.search({ ...base, status: "PENDING" })).toHaveLength(1)
    })

    test("an unknown report is absent rather than an empty record", async () => {
        const { service } = setup()

        expect(await service.get(404n)).toBeNull()
    })

    test("deleting a report removes it and reports whether anything was there", async () => {
        const { service } = setup()
        const created = await service.submit(actor("10"), body())
        if (created.outcome !== "created") throw new Error("setup")

        expect(await service.delete(created.report.reportId)).toBe(true)
        expect(await service.delete(created.report.reportId)).toBe(false)
    })
})

describe("who is acting", () => {
    test("callers with no Bungie account cannot act as a person", () => {
        expect(
            SiteActor.fromAuth({
                isAdmin: true,
                bungieMembershipIds: [],
                destinyMembershipIds: [],
                scopes: [],
                clientId: "bot"
            })
        ).toBeNull()
        expect(SiteActor.fromAuth(undefined)).toBeNull()
    })

    test("a person owns records filed under any Bungie account they linked", () => {
        const person = SiteActor.fromAuth({
            isAdmin: false,
            bungieMembershipId: "1",
            bungieMembershipIds: ["1", "2"],
            destinyMembershipIds: [],
            scopes: []
        })!

        expect(person.owns(2n)).toBe(true)
        expect(person.owns(3n)).toBe(false)
    })
})
