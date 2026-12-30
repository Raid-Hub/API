import { expectOk } from "@/lib/test-utils"
import { expect, test } from "bun:test"
import { manifestRoute } from "./manifest"

test("manifest 200", async () => {
    const result = await manifestRoute.$mock()

    expectOk(result)
})

test("manifest names seasons from the season table, not from Bungie", async () => {
    const result = await manifestRoute.$mock()

    expectOk(result)
    if (result.type === "ok") {
        expect(result.parsed.seasons[0].name).toBe("Red War")
    }
})
