process.env.POSTGRES_USER ||= "dev"
process.env.POSTGRES_PASSWORD ||= "password"
process.env.POSTGRES_WRITABLE_USER ||= "dev"
process.env.POSTGRES_WRITABLE_PASSWORD ||= "password"
process.env.BUNGIE_API_KEY ||= "test-bungie-key"

import { TEST_ISSUER, testAuthService } from "./test-fakes/auth-service"
import { installBungieFetchFake } from "./test-fakes/bungie-fetch"
import { startR2Fake } from "./test-fakes/r2-server"

installBungieFetchFake()

// Tests never talk to a real bucket, whatever .env or CI provide.
process.env.R2_ENDPOINT = startR2Fake()
process.env.R2_ACCESS_KEY_ID = "test"
process.env.R2_SECRET_ACCESS_KEY = "test"
process.env.R2_BUCKET = "test"

// The auth service's keys are served locally, whatever .env or CI provide.
process.env.AUTH_JWKS_URL = testAuthService.start()
process.env.AUTH_ISSUER = TEST_ISSUER
