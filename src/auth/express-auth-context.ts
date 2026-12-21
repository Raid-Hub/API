import type { ApiClient } from "./api-keys"
import type { JWTAuthContext } from "./jwt"

declare global {
    namespace Express {
        interface Request {
            auth?: JWTAuthContext
            apiClient?: ApiClient
        }
    }
}

export {}
