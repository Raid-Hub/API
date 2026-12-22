import { readerMethods } from "@/integrations/postgres/reader"
import { createFakePgPool } from "@/lib/test-fakes/fake-pg-pool"
import { describe, expect, test } from "bun:test"
import { PantheonCustomRaceEntryService } from "./custom"

const serviceOver = (relations: Parameters<typeof createFakePgPool>[0]) => {
    const { pool } = createFakePgPool(relations)
    return new PantheonCustomRaceEntryService(readerMethods(pool))
}

describe("PantheonCustomRaceEntryService.getEntryForPlayer", () => {
    test("returns the snapshot placement when the legacy view has been dropped", async () => {
        const service = serviceOver({
            pantheon_custom_race_snapshot: {
                rows: [{ instanceId: "16000000001", rank: 1, versionId: 134 }]
            }
        })

        const entry = await service.getEntryForPlayer("4611686018431345888")

        expect(entry).toMatchObject({ instanceId: "16000000001", rank: 1, versionId: 134 })
    })

    test("falls back to the legacy view when the snapshot table does not exist yet", async () => {
        const service = serviceOver({
            team_pantheon_custom_race_leaderboard: {
                rows: [{ instanceId: "16000000002", rank: 7, versionId: 134 }]
            }
        })

        const entry = await service.getEntryForPlayer("4611686018431345888")

        expect(entry).toMatchObject({ instanceId: "16000000002", rank: 7 })
    })

    test("returns null when neither relation exists", async () => {
        const entry = await serviceOver({}).getEntryForPlayer("4611686018431345888")

        expect(entry).toBeNull()
    })

    test("returns null when the player has no placement in the snapshot", async () => {
        const service = serviceOver({ pantheon_custom_race_snapshot: { rows: [] } })

        expect(await service.getEntryForPlayer("4611686018431345888")).toBeNull()
    })
})
