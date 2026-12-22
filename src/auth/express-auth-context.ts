import type { ApiClient } from "./api-keys"
import type { AuthContext } from "./auth-context"

declare global {
    namespace Express {
        interface Request {
            auth?: AuthContext
            apiClient?: ApiClient
        }
    }
}

export {}
