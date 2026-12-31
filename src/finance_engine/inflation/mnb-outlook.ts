/**
 * Map a published MNB Inflation Report ref onto the estimator outlook input
 * (ADR 0060 / ADR 0061). Uses the latest issue's forecast annual inflation rows.
 */

import type { MnbInflationOutlook } from './types'

export interface PublishedMnbInflationReportAnnualRow {
  year: string
  kind?: string
  inflationPct: number
}

export interface PublishedMnbInflationReportIssue {
  id: string
  inflationTargetPct?: number | null
  annual: ReadonlyArray<PublishedMnbInflationReportAnnualRow>
}

export interface PublishedMnbInflationReportFile {
  latestIssueId?: string | null
  reports: ReadonlyArray<PublishedMnbInflationReportIssue>
}

/** Latest published forecast years, or null when the file has no usable outlook. */
export function mnbOutlookFromPublishedInflationReport(
  file: PublishedMnbInflationReportFile | null | undefined
): MnbInflationOutlook | null {
  if (!file || !Array.isArray(file.reports) || file.reports.length === 0) {
    return null
  }
  const latest =
    (file.latestIssueId
      ? file.reports.find((report) => report.id === file.latestIssueId)
      : undefined) ?? file.reports[file.reports.length - 1]
  if (!latest) {
    return null
  }
  const annual = latest.annual
    .filter((row: PublishedMnbInflationReportAnnualRow) => row.kind == null || row.kind === 'forecast')
    .filter(
      (row: PublishedMnbInflationReportAnnualRow) =>
        /^\d{4}$/.test(String(row.year)) && Number.isFinite(Number(row.inflationPct))
    )
    .map((row: PublishedMnbInflationReportAnnualRow) => ({
      year: String(row.year),
      inflationPct: Number(row.inflationPct)
    }))
  if (annual.length === 0) {
    return null
  }
  const targetPct =
    latest.inflationTargetPct != null && Number.isFinite(Number(latest.inflationTargetPct))
      ? Number(latest.inflationTargetPct)
      : undefined
  return {
    publishedAt: latest.id,
    annual,
    targetPct
  }
}
