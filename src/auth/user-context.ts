import { RequestHandler } from "express"
import type { IncomingHttpHeaders } from "http"
import { AuthTokenResolver } from "./token-resolver"

const resolver = AuthTokenResolver.fromEnv()

/** Resolve the Bearer token into auth context (used by Express middleware and route $mock). */
export const authFromHeaders = (headers: IncomingHttpHeaders) => resolver.resolve(headers)

export const attachUserAuth: RequestHandler = async (req, _res, next) => {
    req.auth = await authFromHeaders(req.headers)
    next()
}
