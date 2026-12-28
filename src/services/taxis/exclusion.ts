// Must match taxiCutoffSeconds and the rule in Services lib/services/taxis, which sets team size.
export const TAXI_CUTOFF_SECONDS = 60

/** True for an instance_player row that an approved taxi left early, so it is not part of the team. */
export const sqlIsExcludedTaxi = (instancePlayerAlias: string) => `(
    NOT ${instancePlayerAlias}.completed
    AND ${instancePlayerAlias}.time_played_seconds < ${TAXI_CUTOFF_SECONDS}
    AND EXISTS (
        SELECT 1 FROM core.bot_account taxi
        WHERE taxi.membership_id = ${instancePlayerAlias}.membership_id AND taxi.status = 'approved'
    )
)`
