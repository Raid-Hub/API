process.env.JWT_SECRET ||= "test-jwt-secret"
process.env.CLIENT_SECRET ||= "test-client-secret"
process.env.ADMIN_CLIENT_SECRET ||= "test-admin-secret"
process.env.POSTGRES_USER ||= "dev"
process.env.POSTGRES_PASSWORD ||= "password"
process.env.POSTGRES_WRITABLE_USER ||= "dev"
process.env.POSTGRES_WRITABLE_PASSWORD ||= "password"
process.env.BUNGIE_API_KEY ||= "test-bungie-key"

import { TestDatabaseGuard } from "./test-database-guard"
import { installBungieFetchFake } from "./test-fakes/bungie-fetch"
import { startR2Fake } from "./test-fakes/r2-server"

await new TestDatabaseGuard(process.env).enforce()

installBungieFetchFake()

// Tests never talk to a real bucket, whatever .env or CI provide.
process.env.R2_ENDPOINT = startR2Fake()
process.env.R2_ACCESS_KEY_ID = "test"
process.env.R2_SECRET_ACCESS_KEY = "test"
process.env.R2_BUCKET = "test"
