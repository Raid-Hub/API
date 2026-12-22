export class RaidHubApiError extends Error {
    constructor(
        readonly status: number,
        readonly code: string,
        message: string,
        readonly retryAfterSeconds?: number
    ) {
        super(message)
    }
}

export class RaidHubClient {
    constructor(
        /** Absent for callers authenticated by token, which are not yet forwarded to the API. */
        private readonly apiKey: string | undefined,
        private readonly baseUrl = "https://api.raidhub.io",
        private readonly fetchImpl: typeof fetch = fetch,
        private readonly timeoutMs = 10_000
    ) {}

    async get(path: string, query: Record<string, string | number | undefined> = {}) {
        const url = new URL(path, this.baseUrl)
        for (const [key, value] of Object.entries(query)) {
            if (value !== undefined) url.searchParams.set(key, String(value))
        }

        const res = await this.fetchImpl(url, {
            headers: {
                ...(this.apiKey ? { "x-api-key": this.apiKey } : {}),
                accept: "application/json"
            },
            signal: AbortSignal.timeout(this.timeoutMs)
        })
        const body = (await res.json().catch(() => null)) as {
            success?: boolean
            response?: unknown
            code?: string
            error?: { message?: string; retryAfterSeconds?: number }
        } | null

        if (body?.success) return body.response

        throw new RaidHubApiError(
            res.status,
            body?.code ?? "UnknownError",
            body?.error?.message ?? `RaidHub API returned ${res.status}`,
            body?.error?.retryAfterSeconds
        )
    }
}
