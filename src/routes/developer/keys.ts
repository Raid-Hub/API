import { RaidHubRoute } from "@/core/RaidHubRoute"
import { zApiKeyLimitError } from "@/schema/errors/ApiKeyLimitError"
import { zApiKeyNotFoundError } from "@/schema/errors/ApiKeyNotFoundError"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { zInsufficientPermissionsError } from "@/schema/errors/InsufficientPermissionsError"
import { zISO8601DateString } from "@/schema/output"
import {
    DeveloperKeysService,
    MAX_ACTIVE_KEYS_PER_OWNER
} from "@/services/api-access/developer-keys"
import { z } from "zod"

const service = new DeveloperKeysService()

const zDeveloperKey = z.object({
    id: z.string(),
    name: z.string().nullable(),
    prefix: z.string(),
    createdAt: zISO8601DateString(),
    lastUsedAt: zISO8601DateString().nullable(),
    revokedAt: zISO8601DateString().nullable()
})

const forbidden = {
    statusCode: 403,
    code: ErrorCode.InsufficientPermissionsError,
    schema: zInsufficientPermissionsError.shape.error
} as const

export const listDeveloperKeysRoute = new RaidHubRoute({
    method: "get",
    description:
        "List the API keys owned by the signed-in user. Key values are never returned after creation. Requires a user token with the raidhub:keys scope.",
    response: {
        success: { statusCode: 200, schema: z.object({ keys: z.array(zDeveloperKey) }) },
        errors: [forbidden]
    },
    async handler(req) {
        if (!req.auth?.scopes.includes("keys:manage") || !req.auth.bungieMembershipId) {
            return RaidHubRoute.fail(ErrorCode.InsufficientPermissionsError, {
                message: "Forbidden" as const
            })
        }
        return RaidHubRoute.ok({ keys: await service.list(req.auth.bungieMembershipId) })
    }
})

export const createDeveloperKeyRoute = new RaidHubRoute({
    method: "post",
    description: `Create an API key for the signed-in user. The key value is returned once and cannot be retrieved again. Each user may hold ${MAX_ACTIVE_KEYS_PER_OWNER} active keys. Requires a user token with the raidhub:keys scope.`,
    body: z.object({ name: z.string().trim().min(1).max(60) }),
    response: {
        success: {
            statusCode: 201,
            schema: zDeveloperKey.extend({ key: z.string() })
        },
        errors: [
            forbidden,
            {
                statusCode: 409,
                code: ErrorCode.ApiKeyLimitError,
                schema: zApiKeyLimitError.shape.error
            }
        ] as const
    },
    async handler(req) {
        if (!req.auth?.scopes.includes("keys:manage") || !req.auth.bungieMembershipId) {
            return RaidHubRoute.fail(ErrorCode.InsufficientPermissionsError, {
                message: "Forbidden" as const
            })
        }
        const result = await service.issue(req.auth.bungieMembershipId, req.body.name)
        if (result.outcome === "suspended") {
            return RaidHubRoute.fail(ErrorCode.InsufficientPermissionsError, {
                message: "Forbidden" as const
            })
        }
        if (result.outcome === "limit") {
            return RaidHubRoute.fail(ErrorCode.ApiKeyLimitError, {
                message: "Revoke an existing key before creating another",
                limit: MAX_ACTIVE_KEYS_PER_OWNER
            })
        }
        return RaidHubRoute.ok(result.key)
    }
})

export const revokeDeveloperKeyRoute = new RaidHubRoute({
    method: "delete",
    description:
        "Revoke one of the signed-in user's API keys. Takes effect within a minute. Requires a user token with the raidhub:keys scope.",
    params: z.object({ keyId: z.string().regex(/^\d{1,18}$/) }).strict(),
    response: {
        success: { statusCode: 200, schema: z.object({ revoked: z.literal(true) }) },
        errors: [
            forbidden,
            {
                statusCode: 404,
                code: ErrorCode.ApiKeyNotFoundError,
                schema: zApiKeyNotFoundError.shape.error
            }
        ] as const
    },
    async handler(req) {
        if (!req.auth?.scopes.includes("keys:manage") || !req.auth.bungieMembershipId) {
            return RaidHubRoute.fail(ErrorCode.InsufficientPermissionsError, {
                message: "Forbidden" as const
            })
        }
        return (await service.revoke(req.auth.bungieMembershipId, req.params.keyId))
            ? RaidHubRoute.ok({ revoked: true as const })
            : RaidHubRoute.fail(ErrorCode.ApiKeyNotFoundError, { keyId: req.params.keyId })
    }
})
