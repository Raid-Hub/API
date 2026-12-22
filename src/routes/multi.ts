import { RaidHubRoute } from "@/core/RaidHubRoute"
import { zSiteMulti } from "@/schema/components/SiteMulti"
import { ErrorCode } from "@/schema/errors/ErrorCode"
import { zInsufficientPermissionsError } from "@/schema/errors/InsufficientPermissionsError"
import { zMultiNotFoundError } from "@/schema/errors/MultiNotFoundError"
import { zMultiSizeError } from "@/schema/errors/MultiSizeError"
import {
    MAX_MULTI_INSTANCES,
    MIN_MULTI_INSTANCES,
    MultisService,
    type MultiView
} from "@/services/site/multis"
import { SiteActor } from "@/services/site/site-actor"
import { z } from "zod"

const multis = new MultisService()

const zInstanceId = z
    .string()
    .regex(/^\d{9,12}$/)
    .transform(BigInt)
const zMultiName = z.string().trim().min(2).max(100)
const zMultiId = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/)

const forbidden = {
    statusCode: 403,
    code: ErrorCode.InsufficientPermissionsError,
    schema: zInsufficientPermissionsError.shape.error
} as const

const notFound = {
    statusCode: 404,
    code: ErrorCode.MultiNotFoundError,
    schema: zMultiNotFoundError.shape.error
} as const

const sizeError = {
    statusCode: 400,
    code: ErrorCode.MultiSizeError,
    schema: zMultiSizeError.shape.error
} as const

const sizeFailure = (count: number) =>
    RaidHubRoute.fail(ErrorCode.MultiSizeError, {
        message: `A multi holds ${MIN_MULTI_INSTANCES} to ${MAX_MULTI_INSTANCES} distinct instances`,
        min: MIN_MULTI_INSTANCES,
        max: MAX_MULTI_INSTANCES,
        count
    })

const forbiddenFailure = () =>
    RaidHubRoute.fail(ErrorCode.InsufficientPermissionsError, { message: "Forbidden" as const })

export const getMultiRoute = new RaidHubRoute({
    method: "get",
    description:
        "A multi: a named set of instances shared by link. ownedByCaller is true only when the request carries a user token for the owner.",
    params: z.object({ multiId: zMultiId }),
    response: {
        success: { statusCode: 200, schema: zSiteMulti },
        errors: [notFound] as const
    },
    async handler(req) {
        const multi = await multis.get(req.params.multiId, SiteActor.fromAuth(req.auth))
        return multi
            ? RaidHubRoute.ok(multi satisfies MultiView)
            : RaidHubRoute.fail(ErrorCode.MultiNotFoundError, { multiId: req.params.multiId })
    }
})

export const createMultiRoute = new RaidHubRoute({
    method: "post",
    description: `Create a multi of ${MIN_MULTI_INSTANCES} to ${MAX_MULTI_INSTANCES} distinct instances. Requires a user token.`,
    body: z.object({
        name: zMultiName,
        instances: z.array(zInstanceId).max(MAX_MULTI_INSTANCES)
    }),
    response: {
        success: { statusCode: 201, schema: zSiteMulti },
        errors: [forbidden, sizeError] as const
    },
    async handler(req) {
        const owner = SiteActor.fromAuth(req.auth)
        if (!owner) return forbiddenFailure()

        const result = await multis.create(owner, req.body.name, req.body.instances)
        return result.outcome === "created"
            ? RaidHubRoute.ok(result.multi)
            : sizeFailure(result.count)
    }
})

export const updateMultiRoute = new RaidHubRoute({
    method: "patch",
    description:
        "Rename a multi and add or remove instances. The result must still hold the allowed number of distinct instances. Only the owner may edit. Requires a user token.",
    params: z.object({ multiId: zMultiId }),
    body: z.object({
        name: zMultiName,
        instances: z
            .object({
                remove: z.array(zInstanceId).min(1).max(MAX_MULTI_INSTANCES).optional(),
                add: z.array(zInstanceId).min(1).max(MAX_MULTI_INSTANCES).optional()
            })
            .optional()
    }),
    response: {
        success: { statusCode: 200, schema: zSiteMulti },
        errors: [forbidden, notFound, sizeError] as const
    },
    async handler(req) {
        const editor = SiteActor.fromAuth(req.auth)
        if (!editor) return forbiddenFailure()

        const result = await multis.update(editor, req.params.multiId, {
            name: req.body.name,
            add: req.body.instances?.add,
            remove: req.body.instances?.remove
        })
        switch (result.outcome) {
            case "updated":
                return RaidHubRoute.ok(result.multi)
            case "not_found":
                return RaidHubRoute.fail(ErrorCode.MultiNotFoundError, {
                    multiId: req.params.multiId
                })
            case "forbidden":
                return forbiddenFailure()
            case "size":
                return sizeFailure(result.count)
        }
    }
})
