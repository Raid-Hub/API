import { ProfileDirectoryService, type AccountRef } from "./profile-directory"
import {
    PostgresReportStore,
    type ClosedStatus,
    type NewReport,
    type ReportSearch,
    type ReportStore,
    type StoredReport
} from "./report-store"
import type { SiteActor } from "./site-actor"

export type { ClosedStatus, ReportSearch, ReportStatus } from "./report-store"

export const MAX_REPORTS_PER_REPORTER_PER_INSTANCE = 3

export type ReportView = Omit<StoredReport, "reporterBungieMembershipId"> & {
    reporter: {
        bungieMembershipId: bigint
        primaryAccount: AccountRef | null
    }
}

export type SubmitReportResult = { outcome: "created"; report: ReportView } | { outcome: "limit" }

export type CloseReportResult =
    | { outcome: "closed"; report: ReportView }
    | { outcome: "not_found" }
    | { outcome: "already_closed" }

export class ReportsService {
    constructor(
        private readonly store: ReportStore = new PostgresReportStore(),
        private readonly directory: Pick<
            ProfileDirectoryService,
            "primaryAccountsOf"
        > = new ProfileDirectoryService()
    ) {}

    async submit(
        reporter: SiteActor,
        report: Omit<NewReport, "reporterBungieMembershipId">
    ): Promise<SubmitReportResult> {
        const result = await this.store.create(
            { ...report, reporterBungieMembershipId: reporter.bungieMembershipId },
            MAX_REPORTS_PER_REPORTER_PER_INSTANCE
        )
        if (result.outcome === "limit") return { outcome: "limit" }
        return { outcome: "created", report: (await this.view([result.report]))[0] }
    }

    async get(reportId: bigint): Promise<ReportView | null> {
        const report = await this.store.find(reportId)
        return report && (await this.view([report]))[0]
    }

    async search(search: ReportSearch): Promise<ReportView[]> {
        return this.view(await this.store.search(search))
    }

    async close(
        reportId: bigint,
        status: ClosedStatus,
        closedBy: SiteActor | null
    ): Promise<CloseReportResult> {
        const closed = await this.store.close(
            reportId,
            status,
            closedBy?.bungieMembershipId ?? null
        )
        if (closed) return { outcome: "closed", report: (await this.view([closed]))[0] }

        return (await this.store.find(reportId))
            ? { outcome: "already_closed" }
            : { outcome: "not_found" }
    }

    /** Every still-pending report on the instance, which may be none. */
    async closePendingForInstance(
        instanceId: bigint,
        status: ClosedStatus,
        closedBy: SiteActor | null
    ): Promise<ReportView[]> {
        return this.view(
            await this.store.closePendingForInstance(
                instanceId,
                status,
                closedBy?.bungieMembershipId ?? null
            )
        )
    }

    delete(reportId: bigint): Promise<boolean> {
        return this.store.delete(reportId)
    }

    private async view(reports: StoredReport[]): Promise<ReportView[]> {
        const primaries = await this.directory.primaryAccountsOf([
            ...new Set(reports.map(r => r.reporterBungieMembershipId))
        ])
        return reports.map(({ reporterBungieMembershipId, ...rest }) => ({
            ...rest,
            reporter: {
                bungieMembershipId: reporterBungieMembershipId,
                primaryAccount: primaries.get(reporterBungieMembershipId) ?? null
            }
        }))
    }
}
