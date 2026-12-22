import { pgAdmin, pgReader } from "@/integrations/postgres"

export const REPORT_STATUSES = ["PENDING", "ACCEPTED", "REJECTED"] as const
export type ReportStatus = (typeof REPORT_STATUSES)[number]
export type ClosedStatus = Exclude<ReportStatus, "PENDING">

export type StoredReport = {
    reportId: bigint
    instanceId: bigint
    status: ReportStatus
    categories: string[]
    heuristics: string[]
    players: string[]
    explanation: string
    isReporterInInstance: boolean
    reporterBungieMembershipId: bigint
    closedByBungieMembershipId: bigint | null
    createdAt: Date
    closedAt: Date | null
}

export type NewReport = Pick<
    StoredReport,
    | "instanceId"
    | "categories"
    | "heuristics"
    | "players"
    | "explanation"
    | "isReporterInInstance"
    | "reporterBungieMembershipId"
>

export type ReportSearch = {
    offset: number
    limit: number
    sort: "createdAt" | "closedAt"
    sortOrder: "asc" | "desc"
    status?: ReportStatus
    text?: string
}

export type CreateReportResult = { outcome: "created"; report: StoredReport } | { outcome: "limit" }

export interface ReportStore {
    /** Refuses once the reporter already has maxPerReporter reports on the instance; concurrent calls cannot race past it. */
    create(report: NewReport, maxPerReporter: number): Promise<CreateReportResult>
    find(reportId: bigint): Promise<StoredReport | null>
    search(search: ReportSearch): Promise<StoredReport[]>
    /** Closes a report only if it is still pending; null otherwise. */
    close(
        reportId: bigint,
        status: ClosedStatus,
        closedBy: bigint | null
    ): Promise<StoredReport | null>
    closePendingForInstance(
        instanceId: bigint,
        status: ClosedStatus,
        closedBy: bigint | null
    ): Promise<StoredReport[]>
    delete(reportId: bigint): Promise<boolean>
}

const COLUMNS = `report_id AS "reportId", instance_id AS "instanceId", status AS "status",
                 categories AS "categories", heuristics AS "heuristics", players AS "players",
                 explanation AS "explanation", is_reporter_in_instance AS "isReporterInInstance",
                 reporter_membership_id AS "reporterBungieMembershipId",
                 closed_by_membership_id AS "closedByBungieMembershipId",
                 created_at AS "createdAt", closed_at AS "closedAt"`

const SORT_COLUMNS = { createdAt: "created_at", closedAt: "closed_at" } as const

export class PostgresReportStore implements ReportStore {
    async create(report: NewReport, maxPerReporter: number): Promise<CreateReportResult> {
        return pgAdmin.transaction(async tx => {
            // The two-int form keeps this lock out of the namespace of any other advisory lock.
            await tx.queryRow(
                "SELECT pg_advisory_xact_lock(hashtext('site.pgcr_report'), hashtext($1))",
                { params: [`${report.reporterBungieMembershipId}:${report.instanceId}`] }
            )
            const existing = await tx.queryRow<{ count: number }>(
                `SELECT COUNT(*)::int AS "count" FROM site.pgcr_report
                 WHERE instance_id = $1::bigint AND reporter_membership_id = $2::bigint`,
                { params: [report.instanceId, report.reporterBungieMembershipId] }
            )
            if ((existing?.count ?? 0) >= maxPerReporter) return { outcome: "limit" }

            const created = await tx.queryRow<StoredReport>(
                `INSERT INTO site.pgcr_report
                    (instance_id, categories, heuristics, players, explanation,
                     is_reporter_in_instance, reporter_membership_id)
                 VALUES ($1::bigint, $2::text[], $3::text[], $4::text[], $5, $6, $7::bigint)
                 RETURNING ${COLUMNS}`,
                {
                    params: [
                        report.instanceId,
                        report.categories,
                        report.heuristics,
                        report.players,
                        report.explanation,
                        report.isReporterInInstance,
                        report.reporterBungieMembershipId
                    ]
                }
            )
            return { outcome: "created", report: created! }
        })
    }

    find(reportId: bigint) {
        return pgReader.queryRow<StoredReport>(
            `SELECT ${COLUMNS} FROM site.pgcr_report WHERE report_id = $1::bigint`,
            { params: [reportId] }
        )
    }

    search(search: ReportSearch) {
        const pattern = search.text ? `%${search.text.replace(/[\\%_]/g, "\\$&")}%` : null
        // sort and sortOrder are closed enums mapped to literals here, never interpolated from input.
        const order = `${SORT_COLUMNS[search.sort]} ${search.sortOrder === "asc" ? "ASC" : "DESC"} NULLS LAST`
        return pgReader.queryRows<StoredReport>(
            `SELECT ${COLUMNS} FROM site.pgcr_report
             WHERE ($1::text IS NULL OR status = $1)
               AND ($2::text IS NULL OR instance_id::text ILIKE $2
                    OR array_to_string(players, ', ') ILIKE $2
                    OR array_to_string(heuristics, ', ') ILIKE $2
                    OR array_to_string(categories, ', ') ILIKE $2
                    OR explanation ILIKE $2)
             ORDER BY ${order}, report_id DESC
             OFFSET $3::int LIMIT $4::int`,
            { params: [search.status ?? null, pattern, search.offset, search.limit] }
        )
    }

    close(reportId: bigint, status: ClosedStatus, closedBy: bigint | null) {
        return pgAdmin.queryRow<StoredReport>(
            `UPDATE site.pgcr_report
             SET status = $2, closed_by_membership_id = $3::bigint, closed_at = NOW()
             WHERE report_id = $1::bigint AND status = 'PENDING'
             RETURNING ${COLUMNS}`,
            { params: [reportId, status, closedBy] }
        )
    }

    closePendingForInstance(instanceId: bigint, status: ClosedStatus, closedBy: bigint | null) {
        return pgAdmin.queryRows<StoredReport>(
            `UPDATE site.pgcr_report
             SET status = $2, closed_by_membership_id = $3::bigint, closed_at = NOW()
             WHERE instance_id = $1::bigint AND status = 'PENDING'
             RETURNING ${COLUMNS}`,
            { params: [instanceId, status, closedBy] }
        )
    }

    async delete(reportId: bigint) {
        const deleted = await pgAdmin.queryRow<{ id: bigint }>(
            `DELETE FROM site.pgcr_report WHERE report_id = $1::bigint RETURNING report_id AS "id"`,
            { params: [reportId] }
        )
        return deleted !== null
    }
}
