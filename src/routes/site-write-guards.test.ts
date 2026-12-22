import { expectErr } from "@/lib/test-utils"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { describe, expect, test } from "bun:test"
import { createMultiRoute, updateMultiRoute } from "./multi"
import { createReportRoute } from "./reports"

const multiId = "01HZZZZZZZZZZZZZZZZZZZZZZZ"

describe("site writes without a user token", () => {
    test("filing a report is refused for a caller with no Bungie account, so reports always name a reporter", async () => {
        const result = await createReportRoute.$mock({
            body: {
                instanceId: "1234567890",
                categories: ["cheating"],
                heuristics: [],
                explanation: "x",
                suspectedPlayers: ["1"],
                selfParticipation: false
            }
        })

        expectErr(result)
        if (result.type === "err") expect(result.code).toBe(ErrorCode.InsufficientPermissionsError)
    })

    test("creating and editing a multi are refused so every multi has an owner who can edit it", async () => {
        const created = await createMultiRoute.$mock({
            body: { name: "run set", instances: ["1234567890", "1234567891"] }
        })
        const updated = await updateMultiRoute.$mock({
            params: { multiId },
            body: { name: "renamed" }
        })

        expectErr(created)
        expectErr(updated)
        if (created.type === "err")
            expect(created.code).toBe(ErrorCode.InsufficientPermissionsError)
        if (updated.type === "err")
            expect(updated.code).toBe(ErrorCode.InsufficientPermissionsError)
    })
})
