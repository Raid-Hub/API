import { pgReader } from "@/integrations/postgres"
import { RaidSeal } from "@/schema/components/SealCatalog"

interface SealRow extends Omit<RaidSeal, "recordHash" | "triumphs" | "otherTriumphs"> {
    recordHash: string
    triumphs: string[]
    otherTriumphs: string[]
}

/** Newest activity first. A seal Services has not filled yet is left out. */
export const listSeals = async (): Promise<RaidSeal[]> => {
    const rows = await pgReader.queryRows<SealRow>(
        `SELECT
            key,
            activity_ids AS "activityIds",
            record_hash::text AS "recordHash",
            title,
            icon_path AS "icon",
            is_legacy AS "legacy",
            triumph_hashes::text[] AS "triumphs",
            other_triumph_hashes::text[] AS "otherTriumphs"
        FROM definitions.seal_definition
        WHERE record_hash IS NOT NULL
        ORDER BY activity_ids[1] DESC`
    )
    return rows.map(row => ({
        ...row,
        recordHash: Number(row.recordHash),
        triumphs: row.triumphs.map(Number),
        otherTriumphs: row.otherTriumphs.map(Number)
    }))
}
