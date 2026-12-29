import type { Request, Response } from "express"

export const corsPreflight = (req: Request, res: Response) => {
    if (req.path.startsWith("/admin")) {
        res.header("Access-Control-Allow-Methods", "GET,POST,PATCH,PUT,DELETE,OPTIONS")
    } else if (req.path.startsWith("/developer")) {
        res.header("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS")
    } else {
        res.header("Access-Control-Allow-Methods", "GET,POST,OPTIONS")
    }
    res.header("Access-Control-Allow-Origin", "*")
    res.header("Access-Control-Allow-Headers", "*")
    res.header("Access-Control-Max-Age", "7200")
    res.sendStatus(204)
}
