// Must match taxiCutoffSeconds and the rule in Services lib/services/taxis, which sets team size.
export const TAXI_CUTOFF_SECONDS = 60

/** True when the membership id belongs to an approved taxi account.
 * The expression must be qualified: an unqualified membership_id binds to taxi.membership_id. */
export const sqlIsApprovedTaxi = (membershipIdExpr: string) => `EXISTS (
    SELECT 1 FROM core.bot_account taxi
    WHERE taxi.membership_id = ${membershipIdExpr} AND taxi.status = 'approved'
)`

/** True for an instance_player row that an approved taxi left early, so it is not part of the team. */
export const sqlIsExcludedTaxi = (instancePlayerAlias: string) => `(
    NOT ${instancePlayerAlias}.completed
    AND ${instancePlayerAlias}.time_played_seconds < ${TAXI_CUTOFF_SECONDS}
    AND ${sqlIsApprovedTaxi(`${instancePlayerAlias}.membership_id`)}
)`
