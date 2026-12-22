declare module "bun" {
    interface Env {
        NODE_ENV?: "test"
        PROD?: string
        PORT?: number
        API_KEYS_PATH: string
        API_KEYS_SOURCE?: "file" | "postgres" | "both"
        ADMIN_CLIENT_SECRET: string
        CLIENT_SECRET: string
        JWT_SECRET: string
        AUTH_JWKS_URL?: string
        AUTH_ISSUER?: string
        AUTH_AUDIENCE?: string
        POSTGRES_USER: string
        POSTGRES_PASSWORD: string
        POSTGRES_HOST?: string
        POSTGRES_PORT?: string
        POSTGRES_WRITABLE_USER: string
        POSTGRES_WRITABLE_PASSWORD: string
        RABBITMQ_USER?: string
        RABBITMQ_PASSWORD?: string
        RABBITMQ_PORT?: string
        RABBIT_API_USER?: string
        RABBIT_API_PASSWORD?: string
        BUNGIE_API_KEY: string
        DISCORD_BOT_TOKEN?: string
        R2_ENDPOINT?: string
        R2_ACCESS_KEY_ID?: string
        R2_SECRET_ACCESS_KEY?: string
        R2_BUCKET?: string
        CLICKHOUSE_DATABASE?: string
        CLICKHOUSE_USER: string
        CLICKHOUSE_PASSWORD: string
        PROMETHEUS_HTTP_PORT?: number
        SENTRY_DSN?: string
        SENTRY_ENVIRONMENT?: string
        LOG_LEVEL?: "debug" | "info" | "warn" | "error"
        METRICS_PORT?: number
    }
}
