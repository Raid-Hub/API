import { zInt64, zNaturalNumber, zNumericalRecordKey, zWholeNumber } from "@/schema/output"
import { registry } from "@/schema/registry"
import { z } from "zod"
import { zInstance } from "./Instance"
import { zPlayerInfo } from "./PlayerInfo"

export type PlayerProfileActivityStats = z.input<typeof zPlayerProfileActivityStats>
export const zPlayerProfileActivityStats = registry.register(
    "PlayerProfileActivityStats",
    z.object({
        activityId: zNaturalNumber(),
        freshClears: zWholeNumber(),
        clears: zWholeNumber(),
        sherpas: zWholeNumber(),
        sherpasRank: zNaturalNumber().nullable().openapi({
            description:
                "Rank on the raid's sherpa leaderboard as of its last refresh; null without sherpas or a rank"
        }),
        fastestInstance: zInstance.nullable()
    })
)

export const zGlobalStat = registry.register(
    "GlobalStat",
    z.object({
        value: z.number(),
        rank: zNaturalNumber().nullable(),
        percentile: z.number().nonnegative().max(1).nullable()
    })
)

export type PlayerProfileGlobalStats = z.input<typeof zPlayerProfileGlobalStats>
export const zPlayerProfileGlobalStats = registry.register(
    "PlayerProfileGlobalStats",
    z.object({
        clears: zGlobalStat,
        freshClears: zGlobalStat,
        sherpas: zGlobalStat,
        totalTimePlayed: zGlobalStat,
        contest: zGlobalStat,
        sumOfBest: zGlobalStat
    })
)

export type WorldFirstEntry = z.input<typeof zWorldFirstEntry>
export const zWorldFirstEntry = registry.register(
    "WorldFirstEntry",
    z.object({
        activityId: zNaturalNumber(),
        instanceId: zInt64(),
        timeAfterLaunch: zWholeNumber(),
        rank: zNaturalNumber(),
        isDayOne: z.boolean(),
        isContest: z.boolean(),
        isWeekOne: z.boolean(),
        isChallengeMode: z.boolean(),
        isGauntletRace: z.boolean().optional()
    })
)

export type GauntletRaceEntry = z.input<typeof zGauntletRaceEntry>
export const zGauntletRaceEntry = registry.register(
    "GauntletRaceEntry",
    z.object({
        instanceId: zInt64(),
        rank: zNaturalNumber(),
        versionId: zNaturalNumber()
    })
)

export type PantheonVersionFirstEntry = z.input<typeof zPantheonVersionFirstEntry>
export const zPantheonVersionFirstEntry = registry.register(
    "PantheonVersionFirstEntry",
    z.object({
        versionId: zNaturalNumber(),
        instanceId: zInt64(),
        rank: zNaturalNumber(),
        isDayOne: z.boolean()
    })
)

/** Route response schema; registered via route's registerResponse(path, schema), not here. */
export type PlayerProfile = z.input<typeof zPlayerProfile>
export const zPlayerProfile = z.object({
    playerInfo: zPlayerInfo,
    isTaxi: z.boolean(),
    stats: z.object({
        global: zPlayerProfileGlobalStats,
        activity: z.record(zNumericalRecordKey(), zPlayerProfileActivityStats)
    }),
    worldFirstEntries: z.record(zNumericalRecordKey(), zWorldFirstEntry.nullable()),
    gauntletRaceEntry: zGauntletRaceEntry.nullable(),
    pantheonVersionFirstEntries: z.record(
        zNumericalRecordKey(),
        zPantheonVersionFirstEntry.nullable()
    )
})
