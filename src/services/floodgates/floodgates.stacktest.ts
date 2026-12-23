import { describe, expect, test } from "bun:test"
import { getFloodgatesRecentId } from "."

describe("getFloodgatesRecentId no mock", () => {
    test("is normally null", async () => {
        const result = await getFloodgatesRecentId()

        expect(result).toBeNull()
    })
})
