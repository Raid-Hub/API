import { spyOn } from "bun:test"

/**
 * A fetch that never answers and rejects only when the caller's AbortSignal fires. A call made
 * without a signal never settles, so tests race it against a deadline to detect that.
 */
export const hangingFetch = ((_input: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal!.reason), {
            once: true
        })
    })) as unknown as typeof fetch

/** Shrinks every AbortSignal.timeout to the given duration so timeout tests do not wait real seconds. */
export const shortenAbortTimeouts = (ms: number) => {
    const original = AbortSignal.timeout.bind(AbortSignal)
    return spyOn(AbortSignal, "timeout").mockImplementation(() => original(ms))
}

/** Rejects if the promise has not settled by the deadline, so a missing timeout fails fast. */
export const settleWithin = async <T>(promise: Promise<T>, ms: number): Promise<T> => {
    let timer: Timer | undefined
    const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("call did not settle: no timeout applied")), ms)
    })
    try {
        return await Promise.race([promise, deadline])
    } finally {
        clearTimeout(timer)
    }
}
