import type {
    ClosedStatus,
    CreateReportResult,
    NewReport,
    ReportSearch,
    ReportStore,
    StoredReport
} from "@/services/site/report-store"

/** In-memory stand-in for site.pgcr_report. */
export class FakeReportStore implements ReportStore {
    private readonly reports: StoredReport[] = []
    private nextId = 1n

    async create(report: NewReport, maxPerReporter: number): Promise<CreateReportResult> {
        const existing = this.reports.filter(
            r =>
                r.instanceId === report.instanceId &&
                r.reporterBungieMembershipId === report.reporterBungieMembershipId
        )
        if (existing.length >= maxPerReporter) return { outcome: "limit" }

        const created: StoredReport = {
            ...report,
            reportId: this.nextId++,
            status: "PENDING",
            closedByBungieMembershipId: null,
            createdAt: new Date(1_700_000_000_000 + Number(this.nextId) * 1000),
            closedAt: null
        }
        this.reports.push(created)
        return { outcome: "created", report: created }
    }

    async find(reportId: bigint) {
        return this.reports.find(r => r.reportId === reportId) ?? null
    }

    async search(search: ReportSearch) {
        const text = search.text?.toLowerCase()
        const matches = this.reports.filter(
            r =>
                (!search.status || r.status === search.status) &&
                (!text ||
                    [
                        String(r.instanceId),
                        r.players.join(", "),
                        r.heuristics.join(", "),
                        r.categories.join(", "),
                        r.explanation
                    ].some(field => field.toLowerCase().includes(text)))
        )
        const key = (r: StoredReport) => r[search.sort]?.getTime() ?? null
        const direction = search.sortOrder === "asc" ? 1 : -1
        matches.sort((a, b) => {
            const [ka, kb] = [key(a), key(b)]
            if (ka === kb) return Number(b.reportId - a.reportId)
            if (ka === null) return 1
            if (kb === null) return -1
            return (ka - kb) * direction
        })
        return matches.slice(search.offset, search.offset + search.limit)
    }

    async close(reportId: bigint, status: ClosedStatus, closedBy: bigint | null) {
        const report = await this.find(reportId)
        if (!report || report.status !== "PENDING") return null
        Object.assign(report, {
            status,
            closedByBungieMembershipId: closedBy,
            closedAt: new Date()
        })
        return report
    }

    async closePendingForInstance(
        instanceId: bigint,
        status: ClosedStatus,
        closedBy: bigint | null
    ) {
        const closed: StoredReport[] = []
        for (const r of this.reports.filter(r => r.instanceId === instanceId)) {
            const result = await this.close(r.reportId, status, closedBy)
            if (result) closed.push(result)
        }
        return closed
    }

    async delete(reportId: bigint) {
        const index = this.reports.findIndex(r => r.reportId === reportId)
        if (index < 0) return false
        this.reports.splice(index, 1)
        return true
    }
}
