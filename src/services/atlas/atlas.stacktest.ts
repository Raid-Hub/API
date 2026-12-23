import { describe, expect, test } from "bun:test"
import { getAtlasStatus } from "."

describe("getAtlasStatus no mock", () => {
    test("is crawling normally", async () => {
        const result = await getAtlasStatus()

        expect(typeof result.isCrawling).toBe("boolean")
        if (result.lag !== null) {
            expect(result.lag).toBeGreaterThanOrEqual(0)
        }
    })
})
