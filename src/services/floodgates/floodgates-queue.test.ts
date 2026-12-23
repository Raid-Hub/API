import { InternalApiError } from "@/lib/utils/internal-api-client"
import { afterAll, afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { getFloodgatesStatus } from "."

describe("getFloodgatesStatus queue lookup", () => {
    const spyFetch = spyOn(globalThis, "fetch")

    beforeEach(() => {
        spyFetch.mockReset()
    })

    afterAll(() => {
        spyFetch.mockRestore()
    })

    afterEach(() => {
        spyFetch.mockReset()
    })

    test("reads the queue that Services declares", async () => {
        spyFetch.mockResolvedValueOnce(
            new Response(
                JSON.stringify({
                    messages: 7,
                    backing_queue_status: { avg_egress_rate: 0.5, avg_ingress_rate: 1 }
                }),
                { headers: { "Content-Type": "application/json" } }
            )
        )

        const result = await getFloodgatesStatus()

        const requested = new URL(String(spyFetch.mock.calls[0][0]))
        expect(requested.pathname).toBe("/api/queues/%2F/pgcr_blocked_retry")
        expect(result.waiting).toBe(7)
    })

    test("a queue the broker does not know surfaces as an InternalApiError for rabbitmq", async () => {
        spyFetch.mockResolvedValueOnce(
            new Response("Object Not Found", { status: 404, statusText: "Not Found" })
        )

        const error = await getFloodgatesStatus().catch(err => err)

        expect(error).toBeInstanceOf(InternalApiError)
        expect(error.serviceName).toBe("rabbitmq")
        expect(error.status).toBe(404)
    })
})
