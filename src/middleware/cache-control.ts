import { Request, RequestHandler } from "express"

export function cacheControl<P, S, B, Q>(
    seconds: number | ((req: Request<P, S, B, Q>) => number)
): RequestHandler<P, S, B, Q> {
    return (req, res, next) => {
        const _send = res.send.bind(res)

        // Responses depend on the caller (Authorization) and on the reflected CORS origin.
        res.vary("Authorization")
        res.vary("Origin")

        res.send = body => {
            if (res.statusCode === 200) {
                const visibility = req.headers.authorization ? "private, " : ""
                res.setHeader(
                    "Cache-Control",
                    `${visibility}max-age=${typeof seconds === "function" ? seconds(req) : seconds}`
                )
            }
            return _send(body)
        }

        next()
    }
}
