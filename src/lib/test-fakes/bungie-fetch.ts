const envelope = (errorCode: number, payload: unknown, errorStatus = "Success", message = "Ok") =>
    new Response(
        JSON.stringify({
            Response: payload,
            ErrorCode: errorCode,
            ThrottleSeconds: 0,
            ErrorStatus: errorStatus,
            Message: message,
            MessageData: {}
        }),
        { headers: { "Content-Type": "application/json" } }
    )

const PLATFORM_ERROR_GROUP_NOT_FOUND = 622
const PLATFORM_ERROR_WEB_AUTH_REQUIRED = 99

const CLAN_IDS_WITH_MEMBERS = new Set(["3148408", "4999487"])

const clanMember = (membershipId: string) => ({
    memberType: 2,
    isOnline: false,
    lastOnlineStatusChange: "0",
    groupId: "3148408",
    destinyUserInfo: {
        membershipType: 3,
        membershipId,
        displayName: `player-${membershipId}`,
        iconPath: "/img/misc/missing_icon_d2.png",
        crossSaveOverride: 0,
        applicableMembershipTypes: [3],
        isPublic: true
    },
    joinDate: "2020-01-01T00:00:00Z"
})

const bungieRoute = (url: URL, method: string): Response => {
    const path = url.pathname.replace(/\/+$/, "")

    if (method === "GET" && path === "/Platform/Destiny2/Manifest") {
        return envelope(1, { version: "fake-manifest" })
    }
    if (method === "POST" && path === "/Platform/Destiny2/Actions/Items/TransferItem") {
        return envelope(
            PLATFORM_ERROR_WEB_AUTH_REQUIRED,
            null,
            "WebAuthRequired",
            "Authentication required"
        )
    }

    const members = path.match(/^\/Platform\/GroupV2\/(\d+)\/Members$/)
    if (method === "GET" && members) {
        return CLAN_IDS_WITH_MEMBERS.has(members[1])
            ? envelope(1, {
                  results: ["4611686018467000001", "4611686018467000002"].map(clanMember),
                  hasMore: false,
                  totalResults: 2
              })
            : envelope(PLATFORM_ERROR_GROUP_NOT_FOUND, null, "GroupNotFound", "Group not found")
    }

    const group = path.match(/^\/Platform\/GroupV2\/(\d+)$/)
    if (method === "GET" && group) {
        const id = group[1]
        if (CLAN_IDS_WITH_MEMBERS.has(id)) {
            return envelope(1, { detail: { groupId: id, groupType: 1, name: `Clan ${id}` } })
        }
        // groupType 2 is a non-clan group
        return id === "1"
            ? envelope(1, { detail: { groupId: id, groupType: 2, name: "Not a clan" } })
            : envelope(PLATFORM_ERROR_GROUP_NOT_FOUND, null, "GroupNotFound", "Group not found")
    }

    return new Response("<html><head><title>Not Found</title></head><body>404</body></html>", {
        status: 404,
        headers: { "Content-Type": "text/html" }
    })
}

/** Serves www.bungie.net from fixtures and leaves every other host to the real fetch. */
export const installBungieFetchFake = () => {
    const realFetch = globalThis.fetch
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : input.toString())
        if (url.hostname !== "www.bungie.net") return realFetch(input, init)
        return Promise.resolve(bungieRoute(url, (init?.method ?? "GET").toUpperCase()))
    }) as typeof fetch
}
