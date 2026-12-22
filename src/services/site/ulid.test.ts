import { describe, expect, test } from "bun:test"
import { Ulid } from "./ulid"

describe("ulid", () => {
    test("matches the shape site.multi accepts, so a generated id is never rejected by the database", () => {
        for (let i = 0; i < 50; i++) {
            expect(Ulid.generate()).toMatch(/^[0-9A-HJKMNP-TV-Z]{26}$/)
        }
    })

    test("ids made later sort after ids made earlier", () => {
        const earlier = Ulid.generate(1_700_000_000_000)
        const later = Ulid.generate(1_700_000_000_001)

        expect(later > earlier).toBe(true)
    })

    test("ids made in the same millisecond still differ", () => {
        expect(Ulid.generate(1_700_000_000_000)).not.toBe(Ulid.generate(1_700_000_000_000))
    })

    test("the time half decodes back to the instant it was made", () => {
        const alphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
        const id = Ulid.generate(1_700_000_000_000)

        const decoded = [...id.slice(0, 10)].reduce((acc, c) => acc * 32 + alphabet.indexOf(c), 0)

        expect(decoded).toBe(1_700_000_000_000)
    })
})
