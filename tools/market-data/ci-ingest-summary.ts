import type { OfferingFrontierHolder } from './offering-archive-frontier.ts'
import type { OfferingListingSource } from './normalize-offerings.ts'
import { OFFERING_FAMILIES, type OfferingFamilyCode } from './offering-families.ts'
import { formatListingDiscoverySummary } from './offering-listing-discovery.ts'
import type { FamilyCode, OfferingListingDiscoveryState } from './types.ts'

export type { OfferingListingSource }

/** PDF outcome identity for Actions summary (typed + tip/backfill sourced). */
export interface OfferingPdfSeriesRef {
  family: FamilyCode
  seriesId: string
  resourceType: string | null
  listingSource: OfferingListingSource
}

/** Unique WK overlay soft-skip series identity. */
export interface WebkincstarSkippedSeriesRef {
  family: FamilyCode
  id: string
  name: string
}

/** Per-source listing row type buckets. */
export interface OfferingListingTypeCounts {
  issue: number
  tap: number
  other: number
}

/** Tip or backfill listing/queue/PDF progress for one Actions summary block. */
export interface OfferingSourceProgress {
  /** Tip listing families OK, or backfill pages merged. */
  familiesOk: number
  /** Tip listing soft-fails, or backfill soft-fails. */
  familiesSoftFailed: number
  /** Backfill only: families with no discovery endBound (could not bootstrap). */
  familiesNoCursor: number
  /** Backfill only: families whose listing discovery cursor is exhausted. */
  familiesExhausted: number
  /** Backfill only: offline tip-only skip (no live backfill). */
  familiesSkipped: number
  rows: OfferingListingTypeCounts
  /** ISSUE rows already hashed on tip archive (not queued). */
  issueKnownHashed: number
  /** ISSUE rows queued for PDF this run. */
  pdfQueue: number
  pdfsDownloaded: number
  pdfsPending: number
  pdfsParseFailed: number
  pdfsSkippedNoSchedule: number
  pdfsDownloadFailed: number
  transcribed: OfferingPdfSeriesRef[]
  parseFailed: OfferingPdfSeriesRef[]
  skipped: OfferingPdfSeriesRef[]
  pending: OfferingPdfSeriesRef[]
  downloadFailed: OfferingPdfSeriesRef[]
}

export function emptyOfferingSourceProgress(): OfferingSourceProgress {
  return {
    familiesOk: 0,
    familiesSoftFailed: 0,
    familiesNoCursor: 0,
    familiesExhausted: 0,
    familiesSkipped: 0,
    rows: { issue: 0, tap: 0, other: 0 },
    issueKnownHashed: 0,
    pdfQueue: 0,
    pdfsDownloaded: 0,
    pdfsPending: 0,
    pdfsParseFailed: 0,
    pdfsSkippedNoSchedule: 0,
    pdfsDownloadFailed: 0,
    transcribed: [],
    parseFailed: [],
    skipped: [],
    pending: [],
    downloadFailed: []
  }
}

/** Fields needed to build the Actions `$GITHUB_STEP_SUMMARY` markdown. */
export interface CiIngestSummaryInput {
  changed: boolean
  asOf: string | null
  /** Quote rows appended this merge (ÁKK ± allampapir ± WK overlay). */
  appendedRows?: number
  skippedDuplicates?: number
  rewrittenRows?: number
  dualSource?: boolean
  retailInterestUpdated?: boolean
  retailInterestSoftFailed: boolean
  inflationUpdated?: boolean
  inflationAppendedRows?: number
  buborUpdated?: boolean
  buborAppendedRows?: number
  mnbInflationReportUpdated?: boolean
  mnbInflationReportSoftFailed?: boolean
  mnbInflationReportTouchedIssues?: number
  settlementCalendarUpdated?: boolean
  settlementCalendarTouchedYears?: number
  webkincstarUpdated?: boolean
  webkincstarHistoricalGateOpen: boolean
  webkincstarHistoricalEnabled: boolean
  webkincstarDatumsFetched: string[]
  webkincstarOverlaySkipped: number
  webkincstarOverlaySkippedSeries: WebkincstarSkippedSeriesRef[]
  webkincstarSeriesInvented: number
  webkincstarSeriesInventedSeries: WebkincstarSkippedSeriesRef[]
  webkincstarFetchFailedDays: number
  webkincstarSoftFailed: boolean
  priceCalendarAppendedDays?: number
  akkResolvedSeries?: number
  akkResolveExtraGets?: number
  wkOriginPromotedSameId?: number
  wkOriginRenamedMerged?: number
  wkOriginResolveMiss?: number
  wkOriginSoftFail?: number
  offeringBackfillFrontier: string | null
  offeringGateFrontier: string | null
  offeringBackfillFrontierHolders: OfferingFrontierHolder[]
  offeringGateFrontierHolders: OfferingFrontierHolder[]
  /** Per-family listing discovery cursors after this run (backfill progress). */
  offeringListingDiscovery?: Partial<
    Record<OfferingFamilyCode, OfferingListingDiscoveryState>
  > | null
  offeringTip: OfferingSourceProgress
  offeringBackfill: OfferingSourceProgress
  /**
   * Archive-only / listing-absent PDF outcomes (e.g. operator reparse of sticky
   * parse_failed not on today’s tip∪backfill pages). Omitted from tip/bf split.
   */
  offeringUnattributed: OfferingSourceProgress
  /** Rolled-up totals (tip+backfill+unattributed) for notice / job outputs. */
  offeringPdfsDownloaded: number
  offeringPdfsPending: number
  offeringPdfsParseFailed: number
  offeringPdfsSkippedNoSchedule: number
  offeringPdfsRefreshQueued?: number
  offeringPdfsRefreshDownloaded?: number
  offeringsUpdated?: boolean
  offeringsSoftFailed: boolean
  cashflowsEnqueued?: number
  cashflowsFetched?: number
  cashflowsFailed?: number
  cashflowsBacklog?: number
  /** ADR 0050: tip offerings cleared of unknown-source calendars this run. */
  wordingCalendarsCleared?: number
  /** ADR 0050: offerings whose paymentDates were upserted from getCashflow. */
  cashflowCalendarsRestored?: number
}

function escapeMdCell(value: string): string {
  // Escape backslashes first so later `\|` insertions stay literal in markdown cells.
  return value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|')
}

function formatTypedSeriesByFamily(rows: readonly OfferingPdfSeriesRef[]): string[] {
  if (rows.length === 0) return []
  const byFamily = new Map<string, string[]>()
  for (const row of rows) {
    const list = byFamily.get(row.family) ?? []
    const type = row.resourceType?.trim() || 'unknown'
    const text = `${row.seriesId} (${type})`
    if (!list.includes(text)) list.push(text)
    byFamily.set(row.family, list)
  }
  const families = [...byFamily.keys()].sort((a, b) => a.localeCompare(b))
  return families.map((family) => {
    const ids = (byFamily.get(family) ?? []).sort((a, b) => a.localeCompare(b))
    return `- **${family}:** ${ids.map(escapeMdCell).join(', ')}`
  })
}

function formatWkSkippedByFamily(rows: readonly WebkincstarSkippedSeriesRef[]): string[] {
  if (rows.length === 0) return []
  const byFamily = new Map<string, string[]>()
  for (const row of rows) {
    const list = byFamily.get(row.family) ?? []
    const text = row.name && row.name !== row.id ? `${row.id} (${row.name})` : row.id
    if (!list.includes(text)) list.push(text)
    byFamily.set(row.family, list)
  }
  const families = [...byFamily.keys()].sort((a, b) => a.localeCompare(b))
  return families.map((family) => {
    const ids = (byFamily.get(family) ?? []).sort((a, b) => a.localeCompare(b))
    return `- **${family}:** ${ids.map(escapeMdCell).join(', ')}`
  })
}

function formatFrontierHolders(holders: readonly OfferingFrontierHolder[]): string {
  if (holders.length === 0) return '(none)'
  const parts = holders.map((h) => {
    const type = h.resourceType ? `/${h.resourceType}` : ''
    return `${h.family}/${h.seriesId}${type}`
  })
  return [...new Set(parts)].sort((a, b) => a.localeCompare(b)).join(', ')
}

function formatRowsCell(rows: OfferingListingTypeCounts): string {
  return `ISSUE=${rows.issue}, TAP_*=${rows.tap}, other=${rows.other}`
}

function sourceBlockTitle(kind: OfferingListingSource): string {
  if (kind === 'unknown') return 'Offerings — unattributed (archive reparse)'
  return `Offerings — ${kind}`
}

function sourceHasActivity(source: OfferingSourceProgress): boolean {
  return (
    source.pdfQueue > 0 ||
    source.pdfsDownloaded > 0 ||
    source.pdfsPending > 0 ||
    source.pdfsParseFailed > 0 ||
    source.pdfsSkippedNoSchedule > 0 ||
    source.pdfsDownloadFailed > 0 ||
    source.transcribed.length > 0 ||
    source.parseFailed.length > 0 ||
    source.skipped.length > 0 ||
    source.pending.length > 0 ||
    source.downloadFailed.length > 0
  )
}

function backfillHasActivity(source: OfferingSourceProgress): boolean {
  return (
    sourceHasActivity(source) ||
    source.familiesOk > 0 ||
    source.familiesSoftFailed > 0 ||
    source.familiesNoCursor > 0 ||
    source.rows.issue + source.rows.tap + source.rows.other > 0
  )
}

/**
 * True only when every in-scope offering family has a discovery cursor and each
 * cursor is exhausted. Partial maps (bootstrap / missing family / `{}` / null)
 * are not exhausted — backfill may still need to run.
 */
export function listingDiscoveryFullyExhausted(
  states: Partial<Record<OfferingFamilyCode, OfferingListingDiscoveryState>> | null | undefined
): boolean {
  if (!states) return false
  for (const family of OFFERING_FAMILIES) {
    const s = states[family]
    if (!s || !s.exhausted) return false
  }
  return true
}

function sourceStatus(updated: boolean | undefined, softFailed: boolean): string {
  if (softFailed) return 'soft-fail'
  if (updated) return 'updated'
  return 'unchanged'
}

function appendOutcomeLists(
  lines: string[],
  source: OfferingSourceProgress,
  kind: OfferingListingSource
): void {
  const label = kind === 'unknown' ? 'unattributed' : kind
  const blocks: Array<{ title: string; rows: readonly OfferingPdfSeriesRef[] }> = [
    { title: `PDF transcribed (${label}) by family:`, rows: source.transcribed },
    { title: `PDF parse_failed (${label}) by family:`, rows: source.parseFailed },
    { title: `PDF skipped_no_schedule (${label}) by family:`, rows: source.skipped },
    { title: `PDF pending (${label}) by family:`, rows: source.pending },
    { title: `PDF download_failed (${label}) by family:`, rows: source.downloadFailed }
  ]
  for (const block of blocks) {
    if (block.rows.length === 0) continue
    lines.push(block.title, '', ...formatTypedSeriesByFamily(block.rows), '')
  }
}

function appendSourceBlock(
  lines: string[],
  source: OfferingSourceProgress,
  kind: OfferingListingSource
): void {
  lines.push(`#### ${sourceBlockTitle(kind)}`, '', '| Metric | Value |', '| --- | --- |')
  if (kind === 'tip') {
    lines.push(`| listing families OK | ${source.familiesOk} |`)
    lines.push(`| listing soft-failed | ${source.familiesSoftFailed} |`)
  } else if (kind === 'backfill') {
    lines.push(`| backfill pages merged | ${source.familiesOk} |`)
    lines.push(`| backfill soft-failed | ${source.familiesSoftFailed} |`)
    lines.push(`| backfill exhausted | ${source.familiesExhausted} |`)
    lines.push(`| backfill no cursor | ${source.familiesNoCursor} |`)
    if (source.familiesSkipped > 0) {
      lines.push(`| backfill skipped (offline) | ${source.familiesSkipped} |`)
    }
  } else {
    lines.push(
      '| note | Not on today’s tip∪backfill listing pages (typically operator reparse of archive-only sticky parse_failed). |'
    )
  }
  if (kind !== 'unknown') {
    lines.push(`| listing rows | ${formatRowsCell(source.rows)} |`)
    lines.push(`| ISSUE known (hashed) | ${source.issueKnownHashed} |`)
  }
  lines.push(`| PDF queue | ${source.pdfQueue} |`)
  lines.push(`| PDFs downloaded | ${source.pdfsDownloaded} |`)
  lines.push(`| PDFs pending | ${source.pdfsPending} |`)
  if (source.pdfsParseFailed > 0) {
    lines.push(`| PDF parse_failed | ${source.pdfsParseFailed} |`)
  }
  if (source.pdfsSkippedNoSchedule > 0) {
    lines.push(`| PDF skipped_no_schedule | ${source.pdfsSkippedNoSchedule} |`)
  }
  if (source.pdfsDownloadFailed > 0) {
    lines.push(`| PDF download_failed | ${source.pdfsDownloadFailed} |`)
  }
  lines.push('')
  appendOutcomeLists(lines, source, kind)
}

/** Short overview token for Sources / notice — cursor detail stays in frontiers. */
function formatDiscoveryToken(
  discovery: Partial<Record<OfferingFamilyCode, OfferingListingDiscoveryState>> | null | undefined
): string {
  if (listingDiscoveryFullyExhausted(discovery)) return 'all exhausted'
  if (!discovery) return 'n/a'
  let seen = 0
  for (const family of OFFERING_FAMILIES) {
    if (discovery[family]) seen += 1
  }
  if (seen === 0) return 'n/a'
  return 'walking'
}

function formatQuotesChanged(result: CiIngestSummaryInput): string {
  const appended = result.appendedRows ?? 0
  const rewritten = result.rewrittenRows ?? 0
  const skipped = result.skippedDuplicates ?? 0
  const dual = result.dualSource ? 'dual-source' : 'ÁKK-only'
  return `appended ${appended} · rewritten ${rewritten} · skipped dup ${skipped} (${dual})`
}

function formatWkChanged(result: CiIngestSummaryInput): string {
  const datums = result.webkincstarDatumsFetched.join(', ') || '(none)'
  const parts = [
    `datums ${datums}`,
    `price-cal +${result.priceCalendarAppendedDays ?? 0}`,
    `invent ${result.webkincstarSeriesInvented}`,
    `overlay-skip ${result.webkincstarOverlaySkipped}`,
    `fetch_failed ${result.webkincstarFetchFailedDays}`
  ]
  return parts.join(' · ')
}

function formatOfferingsChanged(result: CiIngestSummaryInput): string {
  const tip = result.offeringTip
  const bf = result.offeringBackfill
  const pdfs = result.offeringPdfsDownloaded
  const queue = tip.pdfQueue + bf.pdfQueue + result.offeringUnattributed.pdfQueue
  const pending = result.offeringPdfsPending
  const discovery = formatDiscoveryToken(result.offeringListingDiscovery ?? null)
  return `pdfs ${pdfs} · queue ${queue} · pending ${pending} · discovery ${discovery}`
}

function formatCashflowChanged(result: CiIngestSummaryInput): string {
  return `enqueued ${result.cashflowsEnqueued ?? 0} · fetched ${result.cashflowsFetched ?? 0} · failed ${result.cashflowsFailed ?? 0} · backlog ${result.cashflowsBacklog ?? 0}`
}

/**
 * Build the markdown body for `$GITHUB_STEP_SUMMARY` (Market-data ingest).
 * Exported for unit tests.
 */
export function formatCiIngestStepSummary(result: CiIngestSummaryInput): string {
  const tip = result.offeringTip
  const bf = result.offeringBackfill
  const discoveryExhausted = listingDiscoveryFullyExhausted(result.offeringListingDiscovery)
  const showBackfill = !discoveryExhausted && backfillHasActivity(bf)

  const lines: string[] = [
    '### Market-data ingest',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| changed | ${result.changed} |`,
    `| as_of | ${result.asOf ?? ''} |`,
    '',
    '#### Sources (this run)',
    '',
    '| Source | Status | Changed |',
    '| --- | --- | --- |',
    `| Quotes (ÁKK ± allampapir) | ok | ${formatQuotesChanged(result)} |`,
    `| retailInterest | ${sourceStatus(result.retailInterestUpdated, result.retailInterestSoftFailed)} | — |`,
    `| KSH inflation | ${sourceStatus(result.inflationUpdated, false)} | appended ${result.inflationAppendedRows ?? 0} |`,
    `| MNB BUBOR | ${sourceStatus(result.buborUpdated, false)} | appended ${result.buborAppendedRows ?? 0} |`,
    `| MNB Inflation Report | ${sourceStatus(result.mnbInflationReportUpdated, result.mnbInflationReportSoftFailed ?? false)} | touched ${result.mnbInflationReportTouchedIssues ?? 0} |`,
    `| MNB settlement | ${sourceStatus(result.settlementCalendarUpdated, false)} | touched ${result.settlementCalendarTouchedYears ?? 0} years |`,
    `| WebKincstár | ${sourceStatus(result.webkincstarUpdated, result.webkincstarSoftFailed)} | ${formatWkChanged(result)} |`,
    `| Offerings | ${sourceStatus(result.offeringsUpdated, result.offeringsSoftFailed)} | ${formatOfferingsChanged(result)} |`,
    `| getCashflow | ${sourceStatus((result.cashflowsFetched ?? 0) > 0 || (result.cashflowsEnqueued ?? 0) > 0, (result.cashflowsFailed ?? 0) > 0)} | ${formatCashflowChanged(result)} |`,
    ''
  ]

  // Activity/anomaly only — gate+datums already appear in the Sources Changed cell.
  const showWkDetail =
    result.webkincstarSoftFailed ||
    result.webkincstarSeriesInvented > 0 ||
    result.webkincstarOverlaySkipped > 0 ||
    result.webkincstarFetchFailedDays > 0 ||
    (result.akkResolvedSeries ?? 0) > 0 ||
    (result.wkOriginPromotedSameId ?? 0) > 0 ||
    (result.wkOriginRenamedMerged ?? 0) > 0 ||
    (result.wkOriginResolveMiss ?? 0) > 0 ||
    (result.wkOriginSoftFail ?? 0) > 0

  if (showWkDetail) {
    lines.push(
      '#### WebKincstár',
      '',
      '| Metric | Value |',
      '| --- | --- |',
      `| historical gate (shallowest frontier) | ${result.webkincstarHistoricalGateOpen ? 'open' : 'closed'} |`,
      `| historical datums included | ${result.webkincstarHistoricalEnabled ? 'yes' : 'no'} |`,
      `| datums fetched | ${result.webkincstarDatumsFetched.join(', ') || '(none)'} |`,
      `| overlay skipped | ${result.webkincstarOverlaySkipped} |`,
      `| series invented (WK-backfill) | ${result.webkincstarSeriesInvented} |`,
      `| ÁKK resolved (hist) | ${result.akkResolvedSeries ?? 0} |`,
      `| ÁKK resolve extra GETs | ${result.akkResolveExtraGets ?? 0} |`,
      `| WK-origin promote same-id | ${result.wkOriginPromotedSameId ?? 0} |`,
      `| WK-origin rename-merge | ${result.wkOriginRenamedMerged ?? 0} |`,
      `| WK-origin resolve miss | ${result.wkOriginResolveMiss ?? 0} |`,
      `| WK-origin soft-fail | ${result.wkOriginSoftFail ?? 0} |`,
      `| fetch_failed days | ${result.webkincstarFetchFailedDays} |`,
      `| soft-failed | ${result.webkincstarSoftFailed} |`,
      ''
    )

    if (result.webkincstarSeriesInvented > 0) {
      lines.push('Invented WK-origin series (by family):', '')
      lines.push(...formatWkSkippedByFamily(result.webkincstarSeriesInventedSeries))
      lines.push('')
    }

    if (result.webkincstarOverlaySkipped > 0) {
      lines.push('Overlay soft-skipped series (by family):', '')
      lines.push(...formatWkSkippedByFamily(result.webkincstarOverlaySkippedSeries))
      lines.push('')
    }
  }

  if (sourceHasActivity(tip) || tip.familiesOk > 0 || tip.familiesSoftFailed > 0) {
    appendSourceBlock(lines, tip, 'tip')
  } else {
    lines.push(
      '#### Offerings',
      '',
      `| listing discovery | ${formatDiscoveryToken(result.offeringListingDiscovery ?? null)} |`,
      `| PDFs downloaded | ${result.offeringPdfsDownloaded} |`,
      `| PDFs pending | ${result.offeringPdfsPending} |`,
      ''
    )
  }

  if (showBackfill) {
    appendSourceBlock(lines, bf, 'backfill')
  } else if (discoveryExhausted) {
    // Compact note when tip block already shown; otherwise discovery is in Offerings stub.
    if (sourceHasActivity(tip) || tip.familiesOk > 0 || tip.familiesSoftFailed > 0) {
      lines.push(`_Listing discovery: all exhausted (tip-only listings)._`, '')
    }
  }

  const unattributed = result.offeringUnattributed
  if (sourceHasActivity(unattributed)) {
    appendSourceBlock(lines, unattributed, 'unknown')
  }

  const frontierLines: string[] = [
    '#### Offerings — frontiers / totals',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| listing discovery | ${formatDiscoveryToken(result.offeringListingDiscovery ?? null)} |`
  ]
  if (!discoveryExhausted) {
    frontierLines.push(
      `| listing discovery cursors | ${formatListingDiscoverySummary(result.offeringListingDiscovery ?? null, OFFERING_FAMILIES)} |`
    )
  }
  frontierLines.push(
    `| deepest tip-success frontier (archive depth, min) | ${result.offeringBackfillFrontier ?? '(none)'} |`
  )
  if (result.offeringBackfillFrontierHolders.length > 0) {
    frontierLines.push(
      `| deepest tip-success frontier holders | ${formatFrontierHolders(result.offeringBackfillFrontierHolders)} |`
    )
  }
  frontierLines.push(
    `| shallowest tip-success frontier (gate readiness, max) | ${result.offeringGateFrontier ?? '(none)'} |`
  )
  if (result.offeringGateFrontierHolders.length > 0) {
    frontierLines.push(
      `| shallowest tip-success frontier holders | ${formatFrontierHolders(result.offeringGateFrontierHolders)} |`
    )
  }
  frontierLines.push(`| soft-failed | ${result.offeringsSoftFailed} |`)
  if ((result.offeringPdfsRefreshQueued ?? 0) > 0 || (result.offeringPdfsRefreshDownloaded ?? 0) > 0) {
    frontierLines.push(`| incomplete PDF refresh queued | ${result.offeringPdfsRefreshQueued ?? 0} |`)
    frontierLines.push(
      `| incomplete PDF refresh downloaded | ${result.offeringPdfsRefreshDownloaded ?? 0} |`
    )
  }
  if ((result.wordingCalendarsCleared ?? 0) > 0) {
    frontierLines.push(
      `| wording calendars cleared (ADR 0050) | ${result.wordingCalendarsCleared ?? 0} |`
    )
  }
  if ((result.cashflowCalendarsRestored ?? 0) > 0) {
    frontierLines.push(
      `| cashflow calendars restored (ADR 0050) | ${result.cashflowCalendarsRestored ?? 0} |`
    )
  }
  frontierLines.push('')
  const unkQueue = unattributed.pdfQueue
  const unkPending = unattributed.pdfsPending
  const unkPdfs = unattributed.pdfsDownloaded
  frontierLines.push(
    `Totals: pdfs tip=${tip.pdfsDownloaded} bf=${bf.pdfsDownloaded} unk=${unkPdfs} | queue tip=${tip.pdfQueue} bf=${bf.pdfQueue} unk=${unkQueue} | pending tip=${tip.pdfsPending} bf=${bf.pdfsPending} unk=${unkPending}`,
    ''
  )
  lines.push(...frontierLines)

  const softFails: string[] = []
  if (result.retailInterestSoftFailed) softFails.push('| retailInterest | true |')
  if (result.webkincstarSoftFailed) softFails.push('| WebKincstár | true |')
  if (result.offeringsSoftFailed) softFails.push('| Offerings | true |')
  if ((result.cashflowsFailed ?? 0) > 0) {
    softFails.push(`| getCashflow | true (${result.cashflowsFailed} series) |`)
  }
  if (softFails.length > 0) {
    lines.push('#### Soft-fails', '', '| Source | Soft-failed |', '| --- | --- |', ...softFails, '')
  }

  return lines.join('\n')
}

/** Bucket ÁKK resourceType for listing stats. */
export function bucketOfferingResourceType(
  resourceType: string | null | undefined
): keyof OfferingListingTypeCounts {
  const u = (resourceType ?? '').trim().toUpperCase()
  if (u === 'ISSUE') return 'issue'
  if (u.startsWith('TAP')) return 'tap'
  return 'other'
}

/** Re-export for callers that already have extremes. */
export type {
  OfferingFrontierDetail,
  OfferingFrontierHolder
} from './offering-archive-frontier.ts'
