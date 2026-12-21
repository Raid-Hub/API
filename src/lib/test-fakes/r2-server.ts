const KEYS = [
    "content/splash/salvations-edge/large.webp",
    "content/splash/salvations-edge/small.webp",
    "content/splash/root-of-nightmares/large.webp"
]

// Held at module scope so the server is not garbage collected while tests run.
let server: ReturnType<typeof Bun.serve> | null = null

/** Answers S3 ListObjectsV2 for the splash prefix, so R2 reads never leave the machine. */
export const startR2Fake = () => {
    server = Bun.serve({
        port: 0,
        hostname: "127.0.0.1",
        fetch(req) {
            const prefix = new URL(req.url).searchParams.get("prefix") ?? ""
            const contents = KEYS.filter(key => key.startsWith(prefix))
                .map(key => `<Contents><Key>${key}</Key></Contents>`)
                .join("")
            return new Response(
                `<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><IsTruncated>false</IsTruncated>${contents}</ListBucketResult>`,
                { headers: { "Content-Type": "application/xml" } }
            )
        }
    })
    return `http://127.0.0.1:${server.port}`
}
