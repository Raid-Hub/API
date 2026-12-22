import { RequestHandler } from "express"

/** verifyApiKey reflects the request Origin in Access-Control-Allow-Origin, so every response must vary on it. */
export const varyOrigin: RequestHandler = (_req, res, next) => {
    res.vary("Origin")
    next()
}
