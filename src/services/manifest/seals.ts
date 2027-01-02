import { pgReader } from "@/integrations/postgres"
import { RaidSeal, SealTriumph } from "@/schema/components/SealCatalog"

export const SEAL_LANGUAGES = ["en", "es"] as const
export type SealLanguage = (typeof SEAL_LANGUAGES)[number]

export interface SealCatalogRow {
    key: string
    activityIds: number[]
    recordHash: string
    title: string
    icon: string
    legacy: boolean
    triumphs: {
        hash: number
        section: "seal" | "other"
        name: string
        description: string
        icon: string
        objectives: Record<string, string>
    }[]
}

/** Each triumph is listed once, however many seals name it. */
export const toSealCatalog = (rows: SealCatalogRow[]) => {
    const triumphs: Record<number, SealTriumph> = {}
    const seals: RaidSeal[] = rows.map(({ triumphs: entries, recordHash, ...seal }) => {
        for (const { hash, name, description, icon, objectives } of entries) {
            triumphs[hash] = { name, description, icon: icon || null, objectives }
        }
        const section = (name: "seal" | "other") =>
            entries.filter(entry => entry.section === name).map(entry => entry.hash)
        return {
            ...seal,
            recordHash: Number(recordHash),
            triumphs: section("seal"),
            otherTriumphs: section("other")
        }
    })
    return { seals, triumphs }
}

/** Newest activity first. A seal Services has not described yet is left out. */
export const getSealCatalog = async (language: SealLanguage) => {
    const rows = await pgReader.queryRows<SealCatalogRow>(
        `SELECT
            d.key,
            d.activity_ids AS "activityIds",
            c.record_hash::text AS "recordHash",
            c.title,
            c.icon_path AS "icon",
            c.is_legacy AS "legacy",
            c.triumphs
        FROM definitions.seal_definition d
        JOIN definitions.seal_catalog c ON c.seal_key = d.key AND c.language = $1
        ORDER BY d.activity_ids[1] DESC`,
        { params: [language] }
    )
    return toSealCatalog(rows)
}
