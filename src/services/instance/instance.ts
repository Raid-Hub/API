import { pgReader } from "@/integrations/postgres"
import {
    convertStringToBigInt,
    convertStringToDate,
    convertUInt32Value
} from "@/integrations/postgres/transformer"
import { Instance, InstanceBasic } from "@/schema/components/Instance"
import { InstanceExtended } from "@/schema/components/InstanceExtended"
import { InstanceMetadata } from "@/schema/components/InstanceMetadata"
import { InstancePlayerExtended } from "@/schema/components/InstancePlayerExtended"
import { PlayerInfo } from "@/schema/components/PlayerInfo"
import { attachDifficultyTier, resolveDifficultyTier } from "@/services/difficulty-tier/resolve"
import { SQL_IS_DAY_ONE, SQL_IS_PANTHEON } from "@/services/instance/is-day-one"
import { sqlIsApprovedTaxi, sqlIsExcludedTaxi } from "@/services/taxis/exclusion"

type InstanceRow = Omit<Instance, "difficultyTier">

export async function getInstance(instanceId: bigint | string): Promise<Instance | null> {
    const instance = await pgReader.queryRow<InstanceRow>(
        `SELECT
            instance.instance_id AS "instanceId",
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
                    WHEN ig_cact.activity_id IS NOT NULL THEN (
                        av.version_id = 32
                        AND instance.date_completed < COALESCE(activity_definition.contest_end, TIMESTAMP 'epoch')
                    )
                    ELSE instance.date_completed < COALESCE(activity_definition.contest_end, TIMESTAMP 'epoch')
                END
            ) AS "isContest",
            instance.date_completed < COALESCE(activity_definition.week_one_end, TIMESTAMP 'epoch') AS "isWeekOne",
            (b.instance_id IS NOT NULL AND NOT COALESCE(instance.is_whitelisted, false)) AS "isBlacklisted",
            ${SQL_IS_PANTHEON} AS "isPantheon"
        FROM instance
        INNER JOIN activity_version av USING (hash)
        INNER JOIN activity_definition ON activity_definition.id = av.activity_id
        LEFT JOIN (
            SELECT DISTINCT avc.activity_id
            FROM activity_version avc
            WHERE avc.version_id = 32
        ) ig_cact ON ig_cact.activity_id = activity_definition.id
        LEFT JOIN blacklist_instance b USING (instance_id)
        WHERE instance.instance_id = $1::bigint
        LIMIT 1;`,
        {
            params: [instanceId],
            transformers: {
                hash: convertUInt32Value,
                skullHashes: convertUInt32Value
            }
        }
    )

    if (!instance) {
        return null
    }

    return attachDifficultyTier(instance)
}

/** Modifiers in force on a Master raid when the run started, or null when none were recorded. */
async function getModifierHashes(instanceId: bigint | string): Promise<number[] | null> {
    const row = await pgReader.queryRow<{ modifierHashes: number[] }>(
        `SELECT am.modifier_hashes AS "modifierHashes"
        FROM instance
        INNER JOIN activity_version av USING (hash)
        INNER JOIN version_definition vd ON vd.id = av.version_id AND vd.name = 'Master'
        INNER JOIN activity_modifier am ON am.activity_id = av.activity_id
            AND am.version_id = av.version_id
            AND tstzrange(am.starts_at, am.ends_at, '[)') @> instance.date_started
        WHERE instance.instance_id = $1::bigint`,
        { params: [instanceId], transformers: { modifierHashes: convertUInt32Value } }
    )

    return row?.modifierHashes ?? null
}

export async function getInstanceExtended(
    instanceId: bigint | string
): Promise<InstanceExtended | null> {
    const instanceQuery = getInstance(instanceId)
    const leaderboardEntryPromise = getLeaderboardEntryForInstance(instanceId)
    const modifierHashesPromise = getModifierHashes(instanceId)
    const instancePlayersPromise = pgReader.queryRows<InstancePlayerExtended>(
        `
        SELECT 
            completed as "completed",
            ${sqlIsExcludedTaxi("ap")} as "isExcludedTaxi",
            is_first_clear as "isFirstClear",
            ap.sherpas::int as "sherpas",
            time_played_seconds::int as "timePlayedSeconds",
            JSONB_BUILD_OBJECT(
                'membershipId', "membership_id"::text, 
                'membershipType', "membership_type", 
                'iconPath', "icon_path", 
                'displayName', "display_name", 
                'bungieGlobalDisplayName', "bungie_global_display_name", 
                'bungieGlobalDisplayNameCode', "bungie_global_display_name_code", 
                'lastSeen', "last_seen",
                'isPrivate', "is_private",
                'cheatLevel', "cheat_level",
                'isTaxi', ${sqlIsApprovedTaxi("ap.membership_id")}
            ) AS "playerInfo", 
            "t1"."characters_json" AS "characters"
        FROM "instance_player" "ap"
        LEFT JOIN "player" USING (membership_id)
        LEFT JOIN LATERAL (
            SELECT JSONB_AGG(
                JSONB_BUILD_OBJECT(
                    'characterId', "character_id"::text, 
                    'classHash', "class_hash", 
                    'emblemHash', "emblem_hash", 
                    'completed', "completed", 
                    'timePlayedSeconds', "time_played_seconds"::int, 
                    'startSeconds', "start_seconds"::int, 
                    'score', "score"::int, 
                    'kills', "kills"::int, 
                    'assists', "assists"::int, 
                    'deaths', "deaths"::int, 
                    'precisionKills', "precision_kills"::int, 
                    'superKills', "super_kills"::int, 
                    'grenadeKills', "grenade_kills"::int, 
                    'meleeKills', "melee_kills"::int, 
                    'weapons', "weapons_json"
                )
            ) AS "characters_json"
            FROM (
                SELECT "ac".*, "t2".* FROM "instance_character" "ac"
                LEFT JOIN LATERAL (
                    SELECT COALESCE(
                        JSONB_AGG(
                            JSONB_BUILD_OBJECT(
                                'weaponHash', w."weapon_hash", 
                                'canonicalWeaponHash', w."canonical_hash", 
                                'kills', w."kills"::int, 
                                'precisionKills', w."precision_kills"::int
                            )
                        ), '[]'::jsonb
                    ) AS "weapons_json"
                    FROM (
                        SELECT "weapon_hash", "kills", "precision_kills",
                            -- a weapon newer than the last manifest refresh has no definition yet
                            COALESCE("canonical_hash", "weapon_hash") AS "canonical_hash"
                        FROM "instance_character_weapon"
                        LEFT JOIN "definitions"."weapon_definition" "wd" ON "wd"."hash" = "weapon_hash"
                        WHERE "character_id" = "ac"."character_id"
                            AND "membership_id" = "ac"."membership_id" 
                            AND "instance_id" = "ac"."instance_id"
                        ORDER BY "kills" DESC
                    ) AS w
                ) as "t2" ON true
                WHERE "ap"."membership_id" = "ac"."membership_id"
                    AND "ap"."instance_id" = "ac"."instance_id"
                ORDER BY "completed" DESC, "time_played_seconds" DESC
            ) AS "c"
                ) AS "t1" ON true
        WHERE instance_id = $1::bigint
        ORDER BY completed DESC, time_played_seconds DESC;`,
        {
            params: [instanceId],
            transformers: {
                playerInfo: {
                    membershipId: convertStringToBigInt,
                    lastSeen: convertStringToDate
                },
                characters: { characterId: convertStringToBigInt }
            }
        }
    )

    return await instanceQuery.then(async instance => {
        if (!instance) {
            return null
        }
        const instanceMetadataPromise = getInstanceMetadataByHash(instance.hash)

        const leaderboardEntry = await leaderboardEntryPromise
        const rows = await instancePlayersPromise
        // A run that holds only taxis keeps them visible, so clients never show an empty team.
        const onlyTaxis = rows.length > 0 && rows.every(row => row.isExcludedTaxi)

        return {
            ...instance,
            leaderboardRank: leaderboardEntry?.rank ?? null,
            isGauntletRace: leaderboardEntry?.isGauntletRace ?? false,
            metadata: await instanceMetadataPromise,
            modifierHashes: await modifierHashesPromise,
            players: onlyTaxis ? rows.map(row => ({ ...row, isExcludedTaxi: false })) : rows
        }
    })
}

export async function getInstanceMetadataByHash(
    hash: number | string | bigint
): Promise<InstanceMetadata> {
    const metaData = await pgReader.queryRow<InstanceMetadata>(
        `SELECT
            ad.name AS "activityName",
            vd.name AS "versionName",
            ad.is_raid AS "isRaid"
        FROM activity_version ah
        INNER JOIN activity_definition ad ON ad.id = ah.activity_id
        INNER JOIN version_definition vd ON vd.id = ah.version_id
        WHERE hash = $1::bigint
        LIMIT 1;`,
        { params: [hash.toString()] }
    )
    if (!metaData) {
        throw new Error("Metadata not found")
    }
    return metaData
}

export const getLeaderboardEntryForInstance = async (instanceId: bigint | string) => {
    const versionEntry = await pgReader.queryRow<{
        rank: number
    }>(
        `SELECT rank::int
        FROM team_activity_version_leaderboard
        WHERE instance_id = $1::bigint
        ORDER BY rank ASC
        LIMIT 1;`,
        { params: [instanceId] }
    )

    let customRaceEntry: { rank: number } | null = null
    try {
        customRaceEntry = await pgReader.queryRow<{
            rank: number
        }>(
            `SELECT rank::int
            FROM pantheon_custom_race_snapshot
            WHERE instance_id = $1::bigint
            LIMIT 1;`,
            { params: [instanceId] }
        )
    } catch (error) {
        if (
            !(
                typeof error === "object" &&
                error !== null &&
                "code" in error &&
                error.code === "42P01"
            )
        ) {
            throw error
        }

        customRaceEntry = await pgReader.queryRow<{
            rank: number
        }>(
            `SELECT rank::int
            FROM team_pantheon_custom_race_leaderboard
            WHERE instance_id = $1::bigint
            ORDER BY rank ASC
            LIMIT 1;`,
            { params: [instanceId] }
        )
    }

    if (customRaceEntry) {
        return { rank: customRaceEntry.rank, isGauntletRace: true }
    }

    if (versionEntry) {
        return { rank: versionEntry.rank, isGauntletRace: false }
    }

    return null
}

type InstanceBasicRow = Omit<InstanceBasic, "difficultyTier"> & { activityId: number }

export async function getInstanceBasic(instanceId: bigint | string): Promise<InstanceBasic | null> {
    const instance = await pgReader.queryRow<InstanceBasicRow>(
        `SELECT
            instance.instance_id AS "instanceId",
            instance.hash AS "hash",
            av.activity_id::int AS "activityId",
            instance.completed AS "completed",
            instance.player_count::int AS "playerCount",
            instance.score::int AS "score",
            instance.fresh AS "fresh",
            instance.flawless AS "flawless",
            instance.skull_hashes AS "skullHashes",
            instance.date_started AT TIME ZONE 'UTC' AS "dateStarted",
            instance.date_completed AT TIME ZONE 'UTC' AS "dateCompleted",
            instance.season_id::int AS "season",
            instance.duration::int AS "duration",
            instance.platform_type AS "platformType",
            pgcr.date_crawled AS "dateResolved"
        FROM instance
        JOIN pgcr USING (instance_id)
        JOIN activity_version av USING (hash)
        WHERE instance.instance_id = $1::bigint
        LIMIT 1;`,
        {
            params: [instanceId],
            transformers: {
                hash: convertUInt32Value,
                skullHashes: convertUInt32Value
            }
        }
    )

    if (!instance) {
        return null
    }

    return {
        instanceId: instance.instanceId,
        hash: instance.hash,
        completed: instance.completed,
        playerCount: instance.playerCount,
        score: instance.score,
        fresh: instance.fresh,
        flawless: instance.flawless,
        skullHashes: instance.skullHashes,
        dateStarted: instance.dateStarted,
        dateCompleted: instance.dateCompleted,
        season: instance.season,
        duration: instance.duration,
        platformType: instance.platformType,
        dateResolved: instance.dateResolved,
        difficultyTier: await resolveDifficultyTier(instance)
    }
}

export async function getInstancePlayerInfo(instanceId: bigint | string) {
    return await pgReader.queryRows<PlayerInfo>(
        `SELECT 
            player.membership_id AS "membershipId",
            player.membership_type AS "membershipType",
            player.icon_path AS "iconPath",
            player.display_name AS "displayName",
            player.bungie_global_display_name AS "bungieGlobalDisplayName",
            player.bungie_global_display_name_code AS "bungieGlobalDisplayNameCode",
            player.last_seen AS "lastSeen",
            player.is_private AS "isPrivate",
            player.cheat_level AS "cheatLevel",
            ${sqlIsApprovedTaxi("player.membership_id")} AS "isTaxi"
        FROM "instance_player" "ap"
        INNER JOIN "player" USING (membership_id)
        WHERE instance_id = $1::bigint
        ORDER BY completed DESC, time_played_seconds DESC;`,
        { params: [instanceId] }
    )
}
