import { Counter, Gauge, Histogram } from "prom-client"

export const httpRequestTimer = new Histogram({
    name: "incoming_api_request_duration_ms",
    help: "Duration of HTTP requests in ms",
    labelNames: ["path", "status_code"],
    buckets: [0.1, 1, 5, 15, 50, 100, 200, 300, 400, 500, 1000, 2000, 5000, 10000]
})

export const httpErrorCounter = new Counter({
    name: "incoming_api_errors_total",
    help: "Failed API responses by route template and ErrorCode",
    labelNames: ["path", "code"]
})

export const httpRateLimitedCounter = new Counter({
    name: "incoming_api_rate_limited_total",
    help: "Requests rejected with 429 by limiter name",
    labelNames: ["limiter"]
})

export const httpRequestCountByRegion = new Counter({
    name: "incoming_api_requests_total",
    help: "Total number of HTTP requests by region (country code)",
    labelNames: ["region"]
})

const QueryBuckets = [0.1, 0.5, 1, 5, 10, 50, 100, 250, 500, 1000, 5000, 10000]

export const activityHistoryQueryTimer = new Histogram({
    name: "activity_history_query_duration_ms",
    help: "Duration of activity history queries in ms",
    labelNames: ["count", "cutoff", "cursor"],
    buckets: QueryBuckets
})

export const playerProfileQueryTimer = new Histogram({
    name: "player_profile_query_duration_ms",
    help: "Duration of player profile queries in ms",
    labelNames: ["method"],
    buckets: QueryBuckets
})

export const playerSearchQueryTimer = new Histogram({
    name: "search_player_query_duration_ms",
    help: "Duration of player search queries in ms",
    labelNames: ["prefixLength"],
    buckets: QueryBuckets
})

export const postgresConnectionsGauge = new Gauge({
    name: "postgres_connections",
    labelNames: ["pool_name", "connection_state"],
    help: "Number of PostgreSQL connections in the pool and their states"
})

export const httpAuthTokenRejections = new Counter({
    name: "incoming_api_auth_token_rejections_total",
    help: "Auth-service access tokens refused, by reason",
    labelNames: ["reason"]
})
