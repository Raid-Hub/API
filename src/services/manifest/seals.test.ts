import { describe, expect, test } from "bun:test"
import { SealCatalogRow, toSealCatalog } from "./seals"

const row = (triumphs: SealCatalogRow["triumphs"]): SealCatalogRow => ({
    key: "crotas-end",
    activityIds: [13],
    recordHash: "3137935313",
    title: "Swordbearer",
    icon: "/seal.png",
    legacy: false,
    triumphs
})

const triumph = (hash: number, section: "seal" | "other", icon = "/t.png") => ({
    hash,
    section,
    name: "name",
    description: "description",
    icon,
    objectives: {}
})

describe("toSealCatalog", () => {
    test("a raid's other triumphs are not counted as part of the seal", () => {
        const { seals } = toSealCatalog([row([triumph(1, "seal"), triumph(2, "other")])])

        expect([seals[0].triumphs, seals[0].otherTriumphs]).toEqual([[1], [2]])
    })

    test("a record hash past the signed 32 bit range stays positive", () => {
        expect(toSealCatalog([row([])]).seals[0].recordHash).toBe(3137935313)
    })

    test("a missing icon is null rather than an empty path", () => {
        const { triumphs } = toSealCatalog([row([triumph(1, "seal", "")])])

        expect(triumphs[1].icon).toBeNull()
    })
})
