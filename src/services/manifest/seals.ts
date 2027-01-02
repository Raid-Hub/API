import { pgReader } from "@/integrations/postgres"
import { convertUInt32Value } from "@/integrations/postgres/transformer"
import { RaidSeal } from "@/schema/components/SealCatalog"

/** Newest activity first. A seal Services has not filled yet is left out. */
export const listSeals = async () => {
    return await pgReader.queryRows<RaidSeal>(
        `SELECT
            key,
            activity_ids AS "activityIds",
            record_hash AS "recordHash",
            title,
            icon_path AS "icon",
            is_legacy AS "legacy",
            triumph_hashes AS "triumphs",
            other_triumph_hashes AS "otherTriumphs"
        FROM definitions.seal_definition
        WHERE record_hash IS NOT NULL
        ORDER BY activity_ids[1] DESC`,
        {
            transformers: {
                recordHash: convertUInt32Value,
                triumphs: convertUInt32Value,
                otherTriumphs: convertUInt32Value
            }
        }
    )
}
