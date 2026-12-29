import { registry } from "@/schema/registry"
import { z } from "zod"

export enum ErrorCode {
    /** Unauthorized */
    ApiKeyError = "ApiKeyError",
    /** Generic */
    PathValidationError = "PathValidationError",
    QueryValidationError = "QueryValidationError",
    BodyValidationError = "BodyValidationError",
    ApiKeyLimitError = "ApiKeyLimitError",
    ApiKeyNotFoundError = "ApiKeyNotFoundError",
    /** Specific */
    PlayerNotFoundError = "PlayerNotFoundError",
    PlayerPrivateProfileError = "PlayerPrivateProfileError",
    PlayerProtectedResourceError = "PlayerProtectedResourceError",
    InstanceNotFoundError = "InstanceNotFoundError",
    PGCRNotFoundError = "PGCRNotFoundError",
    PlayerNotOnLeaderboardError = "PlayerNotOnLeaderboardError",
    PlayerNotInInstance = "PlayerNotInInstance",
    RaidNotFoundError = "RaidNotFoundError",
    PantheonVersionNotFoundError = "PantheonVersionNotFoundError",
    InvalidActivityVersionComboError = "InvalidActivityVersionComboError",
    ClanNotFound = "ClanNotFoundError",
    ClanNotOnLeaderboardError = "ClanNotOnLeaderboardError",
    TaxiAccountInUseError = "TaxiAccountInUseError",
    AdminQuerySyntaxError = "AdminQuerySyntaxError",
    /** Auth */
    InsufficientPermissionsError = "InsufficientPermissionsError",
    InvalidClientSecretError = "InvalidClientSecretError",
    InvalidDiscordAuthError = "InvalidDiscordAuthError",
    /** RaidHub error */
    InternalServerError = "InternalServerError",
    ServiceUnavailableError = "ServiceUnavailableError",
    RateLimitError = "RateLimitError",
    /** Bungie */
    BungieServiceOffline = "BungieServiceOffline"
}

export const zErrorCode = registry.register("ErrorCode", z.nativeEnum(ErrorCode))
