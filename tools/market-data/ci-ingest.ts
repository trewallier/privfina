import { EXIT_ERROR, EXIT_UNCHANGED, EXIT_UPDATED, ingestMarketData } from './ingest.ts'
import {
  formatCiIngestStepSummary,
  listingDiscoveryFullyExhausted,
  type CiIngestSummaryInput,
  type OfferingPdfSeriesRef,
  type OfferingSourceProgress,
  type WebkincstarSkippedSeriesRef
} from './ci-ingest-summary.ts'
import {
  writeGithubAnnotation,
  writeGithubOutput,
  writeGithubStepSummary
} from './github-output.ts'
import type { OfferingFrontierHolder } from './offering-archive-frontier.ts'
import type { OfferingFamilyCode } from './offering-families.ts'
import type { AkkEnvelope, AllampapirEnvelope } from './types.ts'
import type { WebkincstarReportName } from './webkincstar-reports.ts'

export { formatCiIngestStepSummary, listingDiscoveryFullyExhausted } from './ci-ingest-summary.ts'

export interface CiIngestOptions {
  outRoot: string
  baselineRoot?: string
  rawDir: string
  catalog?: AkkEnvelope
  networkRates?: AkkEnvelope
  allampapirPrices?: Record<string, AllampapirEnvelope>
  skipAllampapir?: boolean
  retailInterestEnvelope?: AllampapirEnvelope
  skipRetailInterest?: boolean
  inflationCsvPath?: string
  inflationCsvBytes?: Uint8Array
  skipInflation?: boolean
  buborXlsPath?: string
  buborXlsBytes?: Uint8Array
  skipBubor?: boolean
  mnbInflationReportDir?: string
  skipMnbInflationReport?: boolean
  settlementCalendarDir?: string
  settlementCalendarYears?: number[]
  skipSettlementCalendar?: boolean
  webkincstarTextByReport?: Partial<Record<WebkincstarReportName, string>>
  webkincstarDatum?: string
  skipWebkincstar?: boolean
  offeringEnvelopesByFamily?: Partial<Record<OfferingFamilyCode, AkkEnvelope>>
  skipOfferings?: boolean
  reparseParseFailed?: boolean
  invalidateWordingCalendars?: boolean
  promoteWkOrigin?: boolean
  fetchImpl?: typeof fetch
  generatedAt?: string
}

export interface CiIngestResult {
  changed: boolean
  asOf: string | null
  appendedRows: number
  skippedDuplicates: number
  rewrittenRows: number
  dualSource: boolean
  retailInterestUpdated: boolean
  inflationUpdated: boolean
  inflationAppendedRows: number
  buborUpdated: boolean
  buborAppendedRows: number
  mnbInflationReportUpdated: boolean
  mnbInflationReportSoftFailed: boolean
  mnbInflationReportTouchedIssues: number
  settlementCalendarUpdated: boolean
  settlementCalendarTouchedYears: number
  webkincstarUpdated: boolean
  priceCalendarAppendedDays: number
  offeringsUpdated: boolean
  offeringPdfsDownloaded: number
  offeringPdfsPending: number
  offeringPdfsParseFailed: number
  offeringPdfsSkippedNoSchedule: number
  offeringPdfsRefreshQueued: number
  offeringPdfsRefreshDownloaded: number
  offeringPdfsTranscribedSeries: OfferingPdfSeriesRef[]
  offeringPdfsParseFailedSeries: OfferingPdfSeriesRef[]
  offeringPdfsSkippedSeries: OfferingPdfSeriesRef[]
  offeringTip: OfferingSourceProgress
  offeringBackfill: OfferingSourceProgress
  offeringUnattributed: OfferingSourceProgress
  /** Deepest (min) tip-success frontier — archive transcription depth. */
  offeringBackfillFrontier: string | null
  offeringBackfillFrontierHolders: OfferingFrontierHolder[]
  /** Shallowest (max) tip-success frontier — WK historical gate readiness. */
  offeringGateFrontier: string | null
  offeringGateFrontierHolders: OfferingFrontierHolder[]
  /** Per-family listing discovery cursors (backfill progress). */
  offeringListingDiscovery: CiIngestSummaryInput['offeringListingDiscovery']
  offeringsSoftFailed: boolean
  webkincstarFetchFailedDays: number
  /** True when historical WK datums ran (gate open **or** explicit CLI datums). */
  webkincstarHistoricalEnabled: boolean
  /** True when the offering-archive depth gate alone would enable scheduled historical. */
  webkincstarHistoricalGateOpen: boolean
  webkincstarDatumsFetched: string[]
  webkincstarOverlaySkipped: number
  webkincstarOverlaySkippedSeries: WebkincstarSkippedSeriesRef[]
  webkincstarSeriesInvented: number
  webkincstarSeriesInventedSeries: WebkincstarSkippedSeriesRef[]
  akkResolvedSeries: number
  akkResolveExtraGets: number
  wkOriginPromotedSameId: number
  wkOriginRenamedMerged: number
  wkOriginResolveMiss: number
  wkOriginSoftFail: number
  webkincstarSoftFailed: boolean
  retailInterestSoftFailed: boolean
  cashflowsEnqueued: number
  cashflowsFetched: number
  cashflowsFailed: number
  cashflowsBacklog: number
  wordingCalendarsCleared: number
  cashflowCalendarsRestored: number
  exitCode: typeof EXIT_UPDATED | typeof EXIT_UNCHANGED | typeof EXIT_ERROR
}

/**
 * Build the quiet Actions `::notice::` one-liner for the overview list.
 * Prefers combined PDF/queue/pending and per-source deltas over tip/bf splits.
 * Exported for unit tests.
 */
export function formatCiIngestNoticeLine(result: {
  changed: boolean
  asOf: string | null
  appendedRows: number
  inflationAppendedRows: number
  buborAppendedRows: number
  settlementCalendarTouchedYears: number
  webkincstarHistoricalGateOpen: boolean
  webkincstarDatumsFetched: string[]
  webkincstarOverlaySkipped: number
  webkincstarSeriesInvented: number
  webkincstarFetchFailedDays: number
  offeringPdfsDownloaded: number
  offeringPdfsPending: number
  offeringPdfsParseFailed: number
  offeringTip: Pick<OfferingSourceProgress, 'pdfQueue'>
  offeringBackfill: Pick<OfferingSourceProgress, 'pdfQueue'>
  offeringUnattributed: Pick<OfferingSourceProgress, 'pdfQueue'>
  offeringListingDiscovery: CiIngestSummaryInput['offeringListingDiscovery']
  cashflowsFetched: number
  cashflowsBacklog: number
  retailInterestSoftFailed: boolean
  webkincstarSoftFailed: boolean
  offeringsSoftFailed: boolean
  mnbInflationReportSoftFailed?: boolean
  offeringBackfillFrontier: string | null
  offeringGateFrontier: string | null
}): string {
  const queue =
    result.offeringTip.pdfQueue +
    result.offeringBackfill.pdfQueue +
    result.offeringUnattributed.pdfQueue
  const discovery = listingDiscoveryFullyExhausted(result.offeringListingDiscovery)
    ? 'exhausted'
    : 'walking'
  const soft: string[] = []
  if (result.retailInterestSoftFailed) soft.push('retailInterest')
  if (result.webkincstarSoftFailed) soft.push('wk')
  if (result.offeringsSoftFailed) soft.push('offerings')
  if (result.mnbInflationReportSoftFailed) soft.push('mnbInflationReport')
  return [
    `changed=${result.changed}`,
    `as_of=${result.asOf ?? ''}`,
    `quotes=+${result.appendedRows}`,
    `inflation=+${result.inflationAppendedRows}`,
    `bubor=+${result.buborAppendedRows}`,
    `settlement=${result.settlementCalendarTouchedYears}`,
    `wk_datums=${result.webkincstarDatumsFetched.length}`,
    `wk_hist_gate=${result.webkincstarHistoricalGateOpen ? 'on' : 'off'}`,
    `wk_overlay_skip=${result.webkincstarOverlaySkipped}`,
    `wk_series_invented=${result.webkincstarSeriesInvented}`,
    `wk_fetch_failed=${result.webkincstarFetchFailedDays}`,
    `cashflow=${result.cashflowsFetched}/${result.cashflowsBacklog}`,
    `offerings_pdfs=${result.offeringPdfsDownloaded}`,
    `offerings_queue=${queue}`,
    `offerings_pending=${result.offeringPdfsPending}`,
    `parse_failed=${result.offeringPdfsParseFailed}`,
    `discovery=${discovery}`,
    `frontier=${result.offeringBackfillFrontier ?? ''}`,
    `gate_frontier=${result.offeringGateFrontier ?? ''}`,
    `soft=${soft.length > 0 ? soft.join(',') : 'none'}`
  ].join(' ')
}

/**
 * CI ingest: merge into outRoot using optional baseline, emit GITHUB_OUTPUT.
 * Exit convention for the workflow: always 0 on success (changed or not); 1 on error.
 * `changed` / `as_of` are written to GITHUB_OUTPUT for job outputs + artifact gating.
 */
export async function runCiIngest(options: CiIngestOptions): Promise<CiIngestResult> {
  const report = await ingestMarketData({
    root: options.outRoot,
    previousRoot: options.baselineRoot,
    rawDir: options.rawDir,
    catalog: options.catalog,
    networkRates: options.networkRates,
    allampapirPrices: options.allampapirPrices,
    skipAllampapir: options.skipAllampapir,
    retailInterestEnvelope: options.retailInterestEnvelope,
    skipRetailInterest: options.skipRetailInterest,
    inflationCsvPath: options.inflationCsvPath,
    inflationCsvBytes: options.inflationCsvBytes,
    skipInflation: options.skipInflation,
    buborXlsPath: options.buborXlsPath,
    buborXlsBytes: options.buborXlsBytes,
    skipBubor: options.skipBubor,
    mnbInflationReportDir: options.mnbInflationReportDir,
    skipMnbInflationReport: options.skipMnbInflationReport,
    settlementCalendarDir: options.settlementCalendarDir,
    settlementCalendarYears: options.settlementCalendarYears,
    skipSettlementCalendar: options.skipSettlementCalendar,
    webkincstarTextByReport: options.webkincstarTextByReport,
    webkincstarDatum: options.webkincstarDatum,
    skipWebkincstar: options.skipWebkincstar,
    offeringEnvelopesByFamily: options.offeringEnvelopesByFamily,
    skipOfferings: options.skipOfferings,
    reparseParseFailed: options.reparseParseFailed,
    invalidateWordingCalendars: options.invalidateWordingCalendars,
    promoteWkOrigin: options.promoteWkOrigin,
    fetchImpl: options.fetchImpl,
    generatedAt: options.generatedAt
  })

  const result: CiIngestResult = {
    changed: report.changed,
    asOf: report.asOf,
    appendedRows: report.appendedRows,
    skippedDuplicates: report.skippedDuplicates,
    rewrittenRows: report.rewrittenRows,
    dualSource: report.dualSource,
    retailInterestUpdated: report.retailInterestUpdated,
    inflationUpdated: report.inflationUpdated,
    inflationAppendedRows: report.inflationAppendedRows,
    buborUpdated: report.buborUpdated,
    buborAppendedRows: report.buborAppendedRows,
    mnbInflationReportUpdated: report.mnbInflationReportUpdated,
    mnbInflationReportSoftFailed: report.mnbInflationReportSoftFailed,
    mnbInflationReportTouchedIssues: report.mnbInflationReportTouchedIssues,
    settlementCalendarUpdated: report.settlementCalendarUpdated,
    settlementCalendarTouchedYears: report.settlementCalendarTouchedYears,
    webkincstarUpdated: report.webkincstarUpdated,
    priceCalendarAppendedDays: report.priceCalendarAppendedDays,
    offeringsUpdated: report.offeringsUpdated,
    offeringPdfsDownloaded: report.offeringPdfsDownloaded,
    offeringPdfsPending: report.offeringPdfsPending,
    offeringPdfsParseFailed: report.offeringPdfsParseFailed,
    offeringPdfsSkippedNoSchedule: report.offeringPdfsSkippedNoSchedule,
    offeringPdfsRefreshQueued: report.offeringPdfsRefreshQueued,
    offeringPdfsRefreshDownloaded: report.offeringPdfsRefreshDownloaded,
    offeringPdfsTranscribedSeries: report.offeringPdfsTranscribedSeries,
    offeringPdfsParseFailedSeries: report.offeringPdfsParseFailedSeries,
    offeringPdfsSkippedSeries: report.offeringPdfsSkippedSeries,
    offeringTip: report.offeringTip,
    offeringBackfill: report.offeringBackfill,
    offeringUnattributed: report.offeringUnattributed,
    offeringBackfillFrontier: report.offeringBackfillFrontier,
    offeringBackfillFrontierHolders: report.offeringBackfillFrontierHolders,
    offeringGateFrontier: report.offeringGateFrontier,
    offeringGateFrontierHolders: report.offeringGateFrontierHolders,
    offeringListingDiscovery: report.offeringListingDiscovery,
    offeringsSoftFailed: report.offeringsSoftFailed,
    webkincstarFetchFailedDays: report.webkincstarFetchFailedDays,
    webkincstarHistoricalEnabled: report.webkincstarHistoricalEnabled,
    webkincstarHistoricalGateOpen: report.webkincstarHistoricalGateOpen,
    webkincstarDatumsFetched: report.webkincstarDatumsFetched,
    webkincstarOverlaySkipped: report.webkincstarOverlaySkipped,
    webkincstarOverlaySkippedSeries: report.webkincstarOverlaySkippedSeries,
    webkincstarSeriesInvented: report.webkincstarSeriesInvented,
    webkincstarSeriesInventedSeries: report.webkincstarSeriesInventedSeries,
    akkResolvedSeries: report.akkResolvedSeries,
    akkResolveExtraGets: report.akkResolveExtraGets,
    wkOriginPromotedSameId: report.wkOriginPromotedSameId,
    wkOriginRenamedMerged: report.wkOriginRenamedMerged,
    wkOriginResolveMiss: report.wkOriginResolveMiss,
    wkOriginSoftFail: report.wkOriginSoftFail,
    webkincstarSoftFailed: report.webkincstarSoftFailed,
    retailInterestSoftFailed: report.retailInterestSoftFailed,
    cashflowsEnqueued: report.cashflowsEnqueued,
    cashflowsFetched: report.cashflowsFetched,
    cashflowsFailed: report.cashflowsFailed,
    cashflowsBacklog: report.cashflowsBacklog,
    wordingCalendarsCleared: report.wordingCalendarsCleared,
    cashflowCalendarsRestored: report.cashflowCalendarsRestored,
    exitCode: report.changed ? EXIT_UPDATED : EXIT_UNCHANGED
  }

  writeGithubOutput('changed', result.changed ? 'true' : 'false')
  writeGithubOutput('as_of', result.asOf ?? '')
  writeGithubOutput('offering_pdfs_downloaded', String(result.offeringPdfsDownloaded))
  writeGithubOutput('offering_pdfs_pending', String(result.offeringPdfsPending))
  writeGithubOutput('offering_pdfs_parse_failed', String(result.offeringPdfsParseFailed))
  writeGithubOutput(
    'offering_pdfs_skipped_no_schedule',
    String(result.offeringPdfsSkippedNoSchedule)
  )
  writeGithubOutput('offering_pdfs_refresh_queued', String(result.offeringPdfsRefreshQueued))
  writeGithubOutput(
    'offering_pdfs_refresh_downloaded',
    String(result.offeringPdfsRefreshDownloaded)
  )
  writeGithubOutput('offering_backfill_frontier', result.offeringBackfillFrontier ?? '')
  writeGithubOutput('offering_gate_frontier', result.offeringGateFrontier ?? '')
  writeGithubOutput('offerings_soft_failed', result.offeringsSoftFailed ? 'true' : 'false')
  writeGithubOutput('webkincstar_fetch_failed_days', String(result.webkincstarFetchFailedDays))
  writeGithubOutput(
    'webkincstar_historical_enabled',
    result.webkincstarHistoricalEnabled ? 'true' : 'false'
  )
  writeGithubOutput(
    'webkincstar_historical_gate_open',
    result.webkincstarHistoricalGateOpen ? 'true' : 'false'
  )
  writeGithubOutput('webkincstar_datums_fetched', result.webkincstarDatumsFetched.join(','))
  writeGithubOutput('webkincstar_overlay_skipped', String(result.webkincstarOverlaySkipped))
  writeGithubOutput('webkincstar_series_invented', String(result.webkincstarSeriesInvented))
  writeGithubOutput('akk_resolved_series', String(result.akkResolvedSeries))
  writeGithubOutput('akk_resolve_extra_gets', String(result.akkResolveExtraGets))
  writeGithubOutput('wk_origin_promoted_same_id', String(result.wkOriginPromotedSameId))
  writeGithubOutput('wk_origin_renamed_merged', String(result.wkOriginRenamedMerged))
  writeGithubOutput('wk_origin_resolve_miss', String(result.wkOriginResolveMiss))
  writeGithubOutput('wk_origin_soft_fail', String(result.wkOriginSoftFail))
  writeGithubOutput('webkincstar_soft_failed', result.webkincstarSoftFailed ? 'true' : 'false')
  writeGithubOutput(
    'retail_interest_soft_failed',
    result.retailInterestSoftFailed ? 'true' : 'false'
  )
  writeGithubOutput(
    'mnb_inflation_report_soft_failed',
    result.mnbInflationReportSoftFailed ? 'true' : 'false'
  )
  writeGithubOutput('inflation_appended_rows', String(result.inflationAppendedRows))
  writeGithubOutput('bubor_appended_rows', String(result.buborAppendedRows))
  writeGithubOutput(
    'settlement_calendar_touched_years',
    String(result.settlementCalendarTouchedYears)
  )
  writeGithubOutput('quote_appended_rows', String(result.appendedRows))
  writeGithubOutput('cashflows_enqueued', String(result.cashflowsEnqueued))
  writeGithubOutput('cashflows_fetched', String(result.cashflowsFetched))
  writeGithubOutput('cashflows_failed', String(result.cashflowsFailed))
  writeGithubOutput('cashflows_backlog', String(result.cashflowsBacklog))
  writeGithubOutput(
    'listing_discovery_exhausted',
    listingDiscoveryFullyExhausted(result.offeringListingDiscovery) ? 'true' : 'false'
  )

  writeGithubStepSummary(formatCiIngestStepSummary(result))

  writeGithubAnnotation('notice', formatCiIngestNoticeLine(result))
  if (result.webkincstarSeriesInvented > 0) {
    writeGithubAnnotation(
      'notice',
      `WebKincstár invented ${result.webkincstarSeriesInvented} series stub(s) (identitySource=webkincstar.allamkincstar.gov.hu)`
    )
  }
  if (result.webkincstarOverlaySkipped > 0) {
    const overlayMsg = `WebKincstár overlay soft-skipped ${result.webkincstarOverlaySkipped} unmatched quote(s); calendar seals withheld for those reports`
    // Expected during offering-archive drain (gate closed); warn only when gate is open.
    writeGithubAnnotation(
      result.webkincstarHistoricalGateOpen ? 'warning' : 'notice',
      overlayMsg
    )
  }
  if (result.webkincstarFetchFailedDays > 0) {
    writeGithubAnnotation(
      'warning',
      `WebKincstár appended ${result.webkincstarFetchFailedDays} fetch_failed calendar day(s)`
    )
  }
  if (result.offeringPdfsParseFailed > 0) {
    writeGithubAnnotation(
      'warning',
      `Offering PDF parse_failed=${result.offeringPdfsParseFailed} (sticky until reparse)`
    )
  }
  if (result.webkincstarSoftFailed) {
    writeGithubAnnotation('warning', 'WebKincstár soft-failed this run')
  }
  if (result.offeringsSoftFailed) {
    writeGithubAnnotation('warning', 'Offerings soft-failed this run')
  }
  if (result.retailInterestSoftFailed) {
    writeGithubAnnotation('warning', 'retailInterest soft-failed this run')
  }
  if (result.mnbInflationReportSoftFailed) {
    writeGithubAnnotation('warning', 'MNB Inflation Report soft-failed this run')
  }

  return result
}
