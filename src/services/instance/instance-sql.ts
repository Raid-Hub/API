import { SQL_IS_DAY_ONE, SQL_IS_PANTHEON } from "@/services/instance/is-day-one"

/** The columns of an Instance, for queries that also use SQL_INSTANCE_JOINS. */
export const SQL_INSTANCE_COLUMNS = `    instance.instance_id AS "instanceId",
    instance.hash AS "hash",
    av.activity_id::int AS "activityId",
    av.version_id::int AS "versionId",
    instance.completed AS "completed",
    instance.player_count::int AS "playerCount",
    instance.score::int AS "score",
    instance.fresh AS "fresh",
    instance.flawless AS "flawless",
    instance.skull_hashes AS "skullHashes",
    instance.date_started AS "dateStarted",
    instance.date_completed AS "dateCompleted",
    instance.season_id::int AS "season",
    instance.duration::int AS "duration",
    instance.platform_type AS "platformType",
    ${SQL_IS_DAY_ONE} AS "isDayOne",
    (
        CASE
            WHEN ph_cact.activity_id IS NOT NULL THEN (
                av.version_id = 32
                AND instance.date_completed < COALESCE(activity_definition.contest_end, TIMESTAMP 'epoch')
            )
            ELSE instance.date_completed < COALESCE(activity_definition.contest_end, TIMESTAMP 'epoch')
        END
    ) AS "isContest",
    instance.date_completed < COALESCE(activity_definition.week_one_end, TIMESTAMP 'epoch') AS "isWeekOne",
    (bi.instance_id IS NOT NULL AND NOT COALESCE(instance.is_whitelisted, false)) AS "isBlacklisted",
    ${SQL_IS_PANTHEON} AS "isPantheon"`

/** Joins everything SQL_INSTANCE_COLUMNS reads onto a row source that has instance_id. */
export const SQL_INSTANCE_JOINS = `INNER JOIN instance USING (instance_id)
    LEFT JOIN blacklist_instance bi USING (instance_id)
    INNER JOIN activity_version av USING (hash)
    INNER JOIN activity_definition ON activity_definition.id = av.activity_id
    LEFT JOIN (
        SELECT DISTINCT avc.activity_id
        FROM activity_version avc
        WHERE avc.version_id = 32
    ) ph_cact ON ph_cact.activity_id = activity_definition.id`
