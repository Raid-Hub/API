import { generateJWT } from "@/auth/jwt"
import { RaidHubRoute } from "@/core/RaidHubRoute"
import { limitAttempts, TokenBucketRateLimiter } from "@/middleware/rate-limit"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { zDigitString } from "@/schema/input"
import { zISO8601DateString } from "@/schema/output"
import { z } from "zod"

const TOKEN_EXPIRY = 3600
const ATTEMPTS_PER_MINUTE = 10
const ATTEMPT_BURST = 20

export const createAdminAuthorizationRoute = (limiter: TokenBucketRateLimiter) =>
    new RaidHubRoute({
        method: "post",
        scope: "admin:*",
        description: "Authorize an admin user. Requires the client secret.",
        body: z.object({
            bungieMembershipId: zDigitString(),
            adminClientSecret: z.string()
        }),
        audit: {
            action: "auth.admin.authorize",
            includeAnonymous: true,
            redactBodyKeys: ["adminClientSecret"]
        },
        middleware: [limitAttempts(limiter, ATTEMPTS_PER_MINUTE)],
        response: {
            success: {
                statusCode: 200,
                schema: z.object({
                    value: z.string(),
                    expires: zISO8601DateString()
                })
            },
            errors: [
                {
                    statusCode: 403,
                    code: ErrorCode.InvalidClientSecretError,
                    schema: z.object({})
                }
            ]
        },
        async handler({ body }) {
            if (body.adminClientSecret === process.env.ADMIN_CLIENT_SECRET) {
                return RaidHubRoute.ok({
                    value: generateJWT(
                        {
                            bungieMembershipId: body.bungieMembershipId,
                            isAdmin: true,
                            destinyMembershipIds: []
                        },
                        TOKEN_EXPIRY
                    ),
                    expires: new Date(Date.now() + TOKEN_EXPIRY * 1000)
                })
            } else {
                return RaidHubRoute.fail(ErrorCode.InvalidClientSecretError, {})
            }
        }
    })

export const adminAuthorizationRoute = createAdminAuthorizationRoute(
    new TokenBucketRateLimiter("authorize_admin", ATTEMPT_BURST)
)
