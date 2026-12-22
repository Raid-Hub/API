import { testAuthService } from "@/lib/test-fakes/auth-service"
import { describe, expect, test } from "bun:test"
import express from "express"
import request from "supertest"
import { adminRouter } from "./index"

const app = express()
app.use(express.json())
app.use("/admin", adminRouter.mountable)

const nonAdminToken = () =>
    testAuthService.token({
        isAdmin: false,
        bungieMembershipId: "123",
        destinyMembershipIds: []
    })

function requestRoute(method: keyof ReturnType<typeof request>, path: string, body?: object) {
    switch (method) {
        case "get":
            return request(app).get(path)
        case "post":
            return body ? request(app)[method](path).send(body) : request(app)[method](path)
        case "put":
            return body ? request(app)[method](path).send(body) : request(app)[method](path)
        case "patch":
            return body ? request(app)[method](path).send(body) : request(app)[method](path)
        case "delete":
            return request(app).delete(path)
        default:
            throw new Error(`Unsupported method: ${method}`)
    }
}

const adminRoutes: { method: keyof ReturnType<typeof request>; path: string; body?: object }[] = [
    {
        method: "post",
        path: "/admin/query",
        body: { query: "SELECT 1", type: "SELECT", ignoreCost: false }
    },
    { method: "get", path: "/admin/reporting/standing/123" },
    { method: "put", path: "/admin/reporting/blacklist/123" },
    { method: "get", path: "/admin/reporting/player/123" },
    { method: "patch", path: "/admin/reporting/player/123", body: {} },
    { method: "get", path: "/admin/vanity" },
    { method: "put", path: "/admin/vanity/123", body: { vanity: "someone" } },
    { method: "delete", path: "/admin/vanity/someone" },
    { method: "get", path: "/admin/pgcr-reports" },
    { method: "get", path: "/admin/pgcr-reports/5" },
    { method: "delete", path: "/admin/pgcr-reports/5" },
    { method: "post", path: "/admin/pgcr-reports/5/close", body: { status: "ACCEPTED" } },
    {
        method: "post",
        path: "/admin/pgcr-reports/instance/1234567890/close",
        body: { status: "REJECTED" }
    },
    { method: "get", path: "/admin/badges" },
    {
        method: "post",
        path: "/admin/badges",
        body: { id: "founder", name: "Founder", description: "Early", iconFileName: "f.png" }
    },
    { method: "put", path: "/admin/badges/founder/holders/123" },
    { method: "delete", path: "/admin/badges/founder/holders/123" }
]

describe.each(adminRoutes)("$method $path", ({ method, path, body }) => {
    test("returns 403 when no authorization provided", async () => {
        const res = await requestRoute(method, path, body)
        expect(res.status).toBe(403)
        expect(res.body.success).toBe(false)
        expect(res.body.code).toBe("InsufficientPermissionsError")
    })

    test("returns 403 when non-admin authorization provided", async () => {
        const res = await requestRoute(method, path, body).set(
            "Authorization",
            "Bearer " + nonAdminToken()
        )
        expect(res.status).toBe(403)
        expect(res.body.success).toBe(false)
        expect(res.body.code).toBe("InsufficientPermissionsError")
    })
})
