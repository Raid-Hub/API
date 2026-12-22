import { pgAdmin, pgReader } from "@/integrations/postgres"

export type DestinyAccount = {
    destinyMembershipId: bigint
    destinyMembershipType: number
    bungieMembershipId: bigint | null
    isPrimary: boolean
    vanity: string | null
}

export type SaveVanityResult = { outcome: "saved"; account: DestinyAccount } | { outcome: "taken" }

export interface ProfileDirectoryStore {
    findByDestinyId(destinyMembershipId: bigint): Promise<DestinyAccount | null>
    findByVanity(vanity: string): Promise<DestinyAccount | null>
    findPrimaryOfBungieAccount(bungieMembershipId: bigint): Promise<DestinyAccount | null>
    findPrimaryOfBungieAccounts(bungieMembershipIds: bigint[]): Promise<DestinyAccount[]>
    listWithVanity(offset: number, limit: number): Promise<DestinyAccount[]>
    /** Creates the account row if absent. A vanity another account holds is reported, not overwritten. */
    saveVanity(
        account: Pick<DestinyAccount, "destinyMembershipId" | "destinyMembershipType">,
        vanity: string
    ): Promise<SaveVanityResult>
    /** Returns the account that held the vanity, or null if nobody did. */
    clearVanity(vanity: string): Promise<DestinyAccount | null>
}

const UNIQUE_VIOLATION = "23505"

const COLUMNS = `destiny_membership_id AS "destinyMembershipId",
                 destiny_membership_type AS "destinyMembershipType",
                 bungie_membership_id AS "bungieMembershipId",
                 is_primary AS "isPrimary",
                 vanity AS "vanity"`

export class PostgresProfileDirectoryStore implements ProfileDirectoryStore {
    findByDestinyId(destinyMembershipId: bigint) {
        return pgReader.queryRow<DestinyAccount>(
            `SELECT ${COLUMNS} FROM site.destiny_account WHERE destiny_membership_id = $1::bigint`,
            { params: [destinyMembershipId] }
        )
    }

    findByVanity(vanity: string) {
        return pgReader.queryRow<DestinyAccount>(
            `SELECT ${COLUMNS} FROM site.destiny_account WHERE vanity = $1`,
            { params: [vanity] }
        )
    }

    findPrimaryOfBungieAccount(bungieMembershipId: bigint) {
        return pgReader.queryRow<DestinyAccount>(
            `SELECT ${COLUMNS} FROM site.destiny_account
             WHERE bungie_membership_id = $1::bigint AND is_primary
             ORDER BY destiny_membership_id
             LIMIT 1`,
            { params: [bungieMembershipId] }
        )
    }

    findPrimaryOfBungieAccounts(bungieMembershipIds: bigint[]) {
        return pgReader.queryRows<DestinyAccount>(
            `SELECT DISTINCT ON (bungie_membership_id) ${COLUMNS} FROM site.destiny_account
             WHERE bungie_membership_id = ANY($1::bigint[]) AND is_primary
             ORDER BY bungie_membership_id, destiny_membership_id`,
            { params: [bungieMembershipIds] }
        )
    }

    listWithVanity(offset: number, limit: number) {
        return pgReader.queryRows<DestinyAccount>(
            `SELECT ${COLUMNS} FROM site.destiny_account
             WHERE vanity IS NOT NULL
             ORDER BY vanity
             OFFSET $1::int LIMIT $2::int`,
            { params: [offset, limit] }
        )
    }

    async saveVanity(
        account: Pick<DestinyAccount, "destinyMembershipId" | "destinyMembershipType">,
        vanity: string
    ): Promise<SaveVanityResult> {
        try {
            const saved = await pgAdmin.queryRow<DestinyAccount>(
                `INSERT INTO site.destiny_account (destiny_membership_id, destiny_membership_type, vanity)
                 VALUES ($1::bigint, $2::int, $3)
                 ON CONFLICT (destiny_membership_id)
                 DO UPDATE SET vanity = EXCLUDED.vanity, updated_at = NOW()
                 RETURNING ${COLUMNS}`,
                { params: [account.destinyMembershipId, account.destinyMembershipType, vanity] }
            )
            return { outcome: "saved", account: saved! }
        } catch (err) {
            if ((err as { code?: string }).code === UNIQUE_VIOLATION) return { outcome: "taken" }
            throw err
        }
    }

    clearVanity(vanity: string) {
        return pgAdmin.queryRow<DestinyAccount>(
            `UPDATE site.destiny_account
             SET vanity = NULL, updated_at = NOW()
             WHERE vanity = $1
             RETURNING ${COLUMNS}`,
            { params: [vanity] }
        )
    }
}
