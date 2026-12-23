import { RaidHubRoute } from "@/core/RaidHubRoute"
import { pgReader } from "@/integrations/postgres"
import { cacheControl } from "@/middleware/cache-control"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { zNaturalNumber } from "@/schema/output"
import { DatabaseError } from "pg"
import { z } from "zod"

const EXPLAIN_PREFIX = "EXPLAIN "
const WRAP_PREFIX = "SELECT * FROM ("
const STATEMENT_TIMEOUT_MS = 60_000

export const adminQueryRoute = new RaidHubRoute({
    isAdministratorRoute: true,
    description: "Run a query against the database",
    method: "post",
    audit: {
        action: "admin.query.execute",
        responseFields: ["type", "cost"]
    },
    body: z.object({
        query: z.string(),
        type: z.enum(["SELECT", "EXPLAIN"]),
        ignoreCost: z.boolean().default(false)
    }),

    response: {
        success: {
            statusCode: 200,
            schema: z.discriminatedUnion("type", [
                z.object({
                    type: z.literal("SELECT"),
                    data: z.array(z.record(z.unknown()))
                }),
                z.object({
                    type: z.literal("HIGH COST"),
                    data: z.null(),
                    cost: z.number(),
                    estimatedDuration: z.number()
                }),
                z.object({
                    type: z.literal("EXPLAIN"),
                    data: z.array(z.string())
                })
            ])
        },
        errors: [
            {
                code: ErrorCode.AdminQuerySyntaxError,
                statusCode: 400,
                schema: z.object({
                    name: z.string(),
                    code: z.string().optional(),
                    message: z.string(),
                    line: z.string().optional(),
                    position: zNaturalNumber().optional()
                })
            }
        ]
    },
    middleware: [cacheControl(5)],
    async handler(req) {
        // Text the database sees before the submitted query, so error positions can be mapped back.
        let prefixLength = 0
        const run = <T>(sql: string, prefix: string) => {
            prefixLength = prefix.length
            return pgReader.queryRows<T>(sql, {
                readOnly: true,
                timeoutMillis: STATEMENT_TIMEOUT_MS,
                signal: req.signal,
                singleStatement: true
            })
        }
        try {
            if (req.body.type === "EXPLAIN") {
                const explained = await run<{ "QUERY PLAN": string }>(
                    `${EXPLAIN_PREFIX}${req.body.query}`,
                    EXPLAIN_PREFIX
                )
                return RaidHubRoute.ok({
                    data: explained.map(r => r["QUERY PLAN"]),
                    type: "EXPLAIN" as const
                })
            }

            // Wrap the query in a subquery to limit the number of rows returned
            // This is not a security measure, but rather a way to prevent the server from
            // returning too much data at once. The client is trusted to not abuse this, but
            // the server will still enforce the limit to prevent mistakes.
            const wrappedQuery = `${WRAP_PREFIX}${req.body.query.replace(
                ";",
                ""
            )}) AS __foo__ LIMIT 50`

            if (req.body.ignoreCost) {
                const rows = await run<Record<string, unknown>>(wrappedQuery, WRAP_PREFIX)
                return RaidHubRoute.ok({ data: rows, type: "SELECT" as const })
            }

            const explained = await run<{ "QUERY PLAN": string }>(
                `${EXPLAIN_PREFIX}${wrappedQuery}`,
                EXPLAIN_PREFIX + WRAP_PREFIX
            )
            const costString = explained[0]["QUERY PLAN"]
                .split(" ")
                .find(s => s.startsWith("(cost="))!
            const minCostString = costString.substring(
                costString.indexOf("=") + 1,
                costString.indexOf("..")
            )
            const maxCostString = costString.substring(costString.indexOf("..") + 2)
            const minCost = parseFloat(minCostString)
            const maxCost = parseFloat(maxCostString)

            if (maxCost > 1_000_000) {
                return RaidHubRoute.ok({
                    data: null,
                    type: "HIGH COST" as const,
                    cost: maxCost,
                    estimatedDuration: (minCost + maxCost) / 2 / 100_000
                })
            }

            const rows = await run<Record<string, unknown>>(wrappedQuery, WRAP_PREFIX)

            return RaidHubRoute.ok({ data: rows, type: "SELECT" as const })
        } catch (err) {
            if (err instanceof DatabaseError) {
                const position = err.position ? Number(err.position) - prefixLength : 0
                const locatable = position >= 1 && position <= req.body.query.length + 1
                return RaidHubRoute.fail(ErrorCode.AdminQuerySyntaxError, {
                    name: err.name,
                    code: err.code || undefined,
                    message: err.message,
                    line: locatable ? req.body.query : undefined,
                    position: locatable ? position : undefined
                })
            } else {
                throw err
            }
        }
    }
})
