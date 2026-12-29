import { RaidHubRoute } from "@/core/RaidHubRoute"
import { cacheControl } from "@/middleware/cache-control"
import { zClanSearchResult } from "@/schema/components/Clan"
import { searchForClan } from "@/services/clans/search"
import { z } from "zod"

export const clanSearchRoute = new RaidHubRoute({
    method: "get",
    description: `Search for clans in the RaidHub database by name.
Only clans with a highly ranked player are stored, so most clans do not appear.`,
    query: z.object({
        query: z.string().trim().min(1).max(64),
        count: z.coerce.number().int().min(1).max(25).default(10)
    }),
    response: {
        success: {
            statusCode: 200,
            schema: z.object({ results: z.array(zClanSearchResult) }).strict()
        }
    },
    middleware: [cacheControl(120)],
    async handler(req) {
        const { query, count } = req.query

        return RaidHubRoute.ok({ results: await searchForClan(query, count) })
    }
})
