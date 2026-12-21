import { ErrorCode } from "@/schema/errors/ErrorCode"
import { InsufficientPermissionsError } from "@/schema/errors/InsufficientPermissionsError"
import { RequestHandler } from "express"

/**
 * Rejects a caller whose stored key does not carry the scope. Keys without stored scopes
 * (legacy file keys, or no key outside PROD) are not scope-limited and pass.
 */
export const requireScope = (scope: string): RequestHandler => {
    return (req, res, next) => {
        const scopes = req.apiClient?.scopes
        if (!scopes || scopes.includes(scope)) return next()

        const body: InsufficientPermissionsError = {
            minted: new Date(),
            success: false,
            code: ErrorCode.InsufficientPermissionsError,
            error: { message: "Forbidden" }
        }
        res.status(403).json(body)
    }
}
