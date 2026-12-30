import { RaidHubRoute } from "@/core/RaidHubRoute"
import { cacheControl } from "@/middleware/cache-control"
import { zActivityDefinition } from "@/schema/components/ActivityDefinition"
import { zFeatDefinition } from "@/schema/components/FeatDefinition"
import { zImageContentData } from "@/schema/components/ImageContentData"
import { zModifierDefinition } from "@/schema/components/ModifierDefinition"
import { zSeasonDefinition } from "@/schema/components/SeasonDefinition"
import { zVersionDefinition } from "@/schema/components/VersionDefinition"
import { zNaturalNumber, zNumericalRecordKey } from "@/schema/output"
import {
    getCheckpointNamesForRaids,
    getVersionCheckpointNames
} from "@/services/manifest/checkpoint-names"
import {
    listActivityDefinitions,
    listFeatDefinitions,
    listHashes,
    listModifierDefinitions,
    listSeasonDefinitions,
    listVersionDefinitions
} from "@/services/manifest/definitions"
import {
    getPantheonActivityIds,
    getPantheonVersionIds,
    sortPantheonActivityIds
} from "@/services/manifest/pantheon"
import { TierBreaks } from "@/services/manifest/tiers"
import { generateSplashUrls, generateVersionSplashUrls } from "@/services/manifest/urls"
import { z } from "zod"

export const manifestRoute = new RaidHubRoute({
    method: "get",
    description: `The RaidHub manifest provides definitions for all activities and versions in the RaidHub database.`,
    middleware: [cacheControl(30)],
    response: {
        success: {
            statusCode: 200,
            schema: z
                .object({
                    hashes: z
                        .record(
                            zNumericalRecordKey("uint32"),
                            z.object({
                                activityId: zNaturalNumber(),
                                versionId: zNaturalNumber()
                            })
                        )
                        .openapi({
                            description:
                                "The mapping of each Bungie.net hash to a RaidHub activityId and versionId"
                        }),
                    activityDefinitions: z
                        .record(zNumericalRecordKey(), zActivityDefinition)
                        .openapi({
                            description: "The mapping of each RaidHub activityId to its definition"
                        }),
                    versionDefinitions: z
                        .record(zNumericalRecordKey(), zVersionDefinition)
                        .openapi({
                            description: "The mapping of each RaidHub versionId to its definition"
                        }),
                    listedRaidIds: z
                        .array(zNaturalNumber())
                        .openapi({
                            description: "The list of all activityId in order of newest to oldest"
                        })
                        .min(8),
                    sunsetRaidIds: z.array(zNaturalNumber()).openapi({
                        description: "The list of inactive raid activityId"
                    }),
                    prestigeRaidIds: z
                        .array(zNaturalNumber())
                        .openapi({
                            description: "The list of raid activityId which had a prestige mode"
                        })
                        .min(3),
                    masterRaidIds: z
                        .array(zNaturalNumber())
                        .openapi({
                            description: "The list of raid activityId which have a master mode"
                        })
                        .min(5),
                    contestRaidIds: z
                        .array(zNaturalNumber())
                        .openapi({
                            description: "The list of raid activityId which had a contest mode"
                        })
                        .min(8),
                    resprisedRaidIds: z.array(zNaturalNumber()).min(3).openapi({
                        description:
                            "The list of raid activityId which have been reprised from Destiny 1"
                    }),
                    resprisedChallengeVersionIds: z.array(zNaturalNumber()).min(3).openapi({
                        description:
                            "The list of version versionId which are the challenge mode for reprised raids"
                    }),
                    pantheonIds: z
                        .array(zNaturalNumber())
                        .openapi({
                            description: "The list of activityId for Pantheon"
                        })
                        .min(1),
                    pantheonVersionIds: z.array(zNaturalNumber()).openapi({
                        description: "Active Pantheon versionId values in display order"
                    }),
                    pantheonSunsetVersionIds: z.array(zNaturalNumber()).openapi({
                        description: "Sunset Pantheon versionId values in display order"
                    }),
                    versionsForActivity: z.record(z.array(zNaturalNumber()).min(1)).openapi({
                        description: "The set of versionId for each activityId"
                    }),
                    rankingTiers: z.array(
                        z.object({
                            minPercentile: z.number().nonnegative().max(1),
                            tierName: z.string(),
                            tierColor: z.string().openapi({
                                description: "A tailwindcss color class for the tier"
                            })
                        })
                    ),
                    feats: z.array(zFeatDefinition),
                    modifiers: z.array(zModifierDefinition).openapi({
                        description:
                            "Names for the hashes in modifierHashes, including modifiers Bungie has removed from its manifest"
                    }),
                    seasons: z.array(zSeasonDefinition).openapi({
                        description: "Every season, oldest first"
                    }),
                    splashUrls: z
                        .record(zNumericalRecordKey(), z.array(zImageContentData))
                        .openapi({
                            description:
                                "The mapping of each RaidHub activityId to its splash image URLs"
                        }),
                    versionSplashUrls: z
                        .record(zNumericalRecordKey(), z.array(zImageContentData))
                        .openapi({
                            description:
                                "The mapping of each RaidHub versionId to its splash image URLs"
                        }),
                    checkpointNames: z.record(zNumericalRecordKey(), z.string()).openapi({
                        description:
                            "The checkpoint encounter name for each raid activityId, used in lowman tag labels"
                    }),
                    versionCheckpointNames: z.record(zNumericalRecordKey(), z.string()).openapi({
                        description:
                            "The checkpoint encounter name for each Pantheon versionId, used in lowman tag labels"
                    })
                })
                .strict()
        }
    },
    handler: async () => {
        const activitiesPromise = listActivityDefinitions()
        const versionsPromise = listVersionDefinitions()
        const [
            activities,
            versions,
            hashes,
            feats,
            modifiers,
            seasons,
            splashUrls,
            versionSplashUrls
        ] = await Promise.all([
            activitiesPromise,
            versionsPromise,
            listHashes(),
            listFeatDefinitions(),
            listModifierDefinitions(),
            listSeasonDefinitions(),
            activitiesPromise.then(generateSplashUrls),
            versionsPromise.then(generateVersionSplashUrls)
        ])
        const raids = activities.filter(a => a.isRaid)
        const pantheonIds = sortPantheonActivityIds(activities, getPantheonActivityIds(activities))
        const { pantheonVersionIds, pantheonSunsetVersionIds } = getPantheonVersionIds(
            versions,
            pantheonIds,
            activities
        )
        const versionsSetForActivity: Record<number, Set<number>> = {}
        for (const { activityId, versionId } of hashes) {
            if (!versionsSetForActivity[activityId]) {
                versionsSetForActivity[activityId] = new Set()
            }
            versionsSetForActivity[activityId].add(versionId)
        }
        const versionsForActivity: Record<number, number[]> = {}
        Object.entries(versionsSetForActivity).forEach(([activityId, set]) => {
            versionsForActivity[parseInt(activityId)] = [...set]
        })

        const listedRaidIds = raids
            .sort((a, b) => {
                if (+a.isSunset ^ +b.isSunset) {
                    return a.isSunset ? 1 : -1
                } else {
                    return b.id - a.id
                }
            })
            .map(a => a.id)
        const versionDefinitionsById = Object.fromEntries(versions.map(data => [data.id, data]))
        const pantheonVersionIdsAll = [...pantheonVersionIds, ...pantheonSunsetVersionIds]

        return RaidHubRoute.ok({
            hashes: Object.fromEntries(
                hashes.map(h => [
                    h.hash,
                    {
                        activityId: h.activityId,
                        versionId: h.versionId
                    }
                ])
            ),
            activityDefinitions: Object.fromEntries(activities.map(data => [data.id, data])),
            versionDefinitions: versionDefinitionsById,
            listedRaidIds,
            sunsetRaidIds: raids.filter(a => a.isSunset).map(a => a.id),
            prestigeRaidIds: [
                ...new Set(hashes.filter(h => h.versionId === 3).map(h => h.activityId))
            ],
            masterRaidIds: [
                ...new Set(hashes.filter(h => h.versionId === 4).map(h => h.activityId))
            ],
            contestRaidIds: raids.filter(a => a.contestEnd !== null).map(a => a.id),
            resprisedRaidIds: versions
                .filter(v => v.associatedActivityId && v.associatedActivityId < 100)
                .map(a => a.associatedActivityId!),
            resprisedChallengeVersionIds: versions.filter(v => v.isChallengeMode).map(v => v.id),
            pantheonIds,
            pantheonVersionIds,
            pantheonSunsetVersionIds,
            versionsForActivity: versionsForActivity,
            rankingTiers: TierBreaks,
            feats: feats,
            modifiers,
            seasons,
            splashUrls: splashUrls,
            versionSplashUrls: versionSplashUrls,
            checkpointNames: getCheckpointNamesForRaids(listedRaidIds),
            versionCheckpointNames: getVersionCheckpointNames(
                pantheonVersionIdsAll,
                versionDefinitionsById
            )
        })
    }
})
