import {
  buildAkkCatalogResolveIndex,
  createAkkResolveBudget,
  type AkkCatalogResolveIndex,
  type AkkResolveBudget
} from './akk-security-resolve.ts'
import { combineSnapshots } from './combine.ts'
import { fetchAkkSnapshots } from './fetch-akk.ts'
import { CsrfSession, fetchAllampapirSnapshots } from './fetch-allampapir.ts'
import { type OfferingFrontierHolder } from './offering-archive-frontier.ts'
import {
  type OfferingPdfSeriesRef,
  type OfferingSourceProgress,
  type WebkincstarSkippedSeriesRef
} from './ci-ingest-summary.ts'
import { loadMarketTree, marketRoot, writeMarketTree } from './io.ts'
import { mergeSnapshot, type MergeResult } from './merge.ts'
import { normalizeAkkSnapshots } from './normalize.ts'
import { normalizeAllampapirSnapshots } from './normalize-allampapir.ts'
import { type OfferingFamilyCode } from './offering-families.ts'
import {
  applyEmptyRetailInterestSoftFail,
  resolveBuborUpdate,
  resolveInflationUpdate,
  resolveRetailInterestUpdate,
  resolveSettlementCalendarUpdate
} from './ingest-refs-stage.ts'
import { resolveMnbInflationReportUpdate } from './ingest-mnb-inflation-report-stage.ts'
import { promoteWkOriginTip, runWebkincstarStage } from './ingest-webkincstar-stage.ts'
import { runOfferingsStage } from './ingest-offerings-stage.ts'
import { runCashflowStage } from './ingest-cashflow-stage.ts'
import {
  emptyNormalizedByFamily,
  type AkkEnvelope,
  type AllampapirEnvelope,
  type NormalizedSnapshot,
  type OfferingListingDiscoveryState
} from './types.ts'
import { validateMarketTree } from './validate.ts'
import { type WebkincstarReportName } from './webkincstar-reports.ts'
import path from 'node:path'

/** Exit: success with changes. */
export const EXIT_UPDATED = 0
/** Exit: hard failure. */
export const EXIT_ERROR = 1
/**
 * Exit: success with no tree changes (local `ingest` CLI only).
 * `ci-ingest` always exits 0 on success and reports `changed` via GITHUB_OUTPUT.
 */
export const EXIT_UNCHANGED = 2

export interface IngestOptions {
  /** Output repo root or path containing data/market/v2 (or the v2 dir itself). */
  root: string
  /**
   * Optional baseline tree to load before merge (e.g. tip of `market-data`).
   * Defaults to `root` when omitted.
   */
  previousRoot?: string
  rawDir: string
  /** Skip ÁKK network; use provided envelopes (tests / offline). */
  catalog?: AkkEnvelope
  networkRates?: AkkEnvelope
  /**
   * Skip allampapir network; use provided per-paper envelopes (and optional meta).
   * When omitted with live ÁKK, allampapir is fetched. When omitted with fixture ÁKK,
   * an empty allampapir snapshot is combined (ÁKK-only offline).
   */
  allampapirPrices?: Record<string, AllampapirEnvelope>
  /** When true, do not fetch allampapir prices or retail interest even if fixtures omitted. */
  skipAllampapir?: boolean
  /**
   * Offline retailInterest get_all_data envelope. When omitted with fixture ÁKK / skip,
   * previous coupons are kept. Live runs refresh retail interest (soft-fail on errors).
   */
  retailInterestEnvelope?: AllampapirEnvelope
  /** Skip only retailInterest fetch/join (keep previous coupons / offered). */
  skipRetailInterest?: boolean
  /**
   * Offline KSH ara0040 CSV path. When omitted with fixture ÁKK / skip,
   * previous inflation refs are kept. Live runs always fetch KSH CSV (hard-fail).
   */
  inflationCsvPath?: string
  /** Raw CSV bytes (tests); takes precedence over inflationCsvPath. */
  inflationCsvBytes?: Uint8Array
  /** Skip only inflation fetch/merge (keep previous refs). */
  skipInflation?: boolean
  /**
   * Offline MNB bubor2.xls path. When omitted with fixture ÁKK / skip,
   * previous bubor refs are kept. Live runs always fetch MNB XLS (hard-fail).
   */
  buborXlsPath?: string
  /** Raw XLS bytes (tests); takes precedence over buborXlsPath. */
  buborXlsBytes?: Uint8Array
  /** Skip only BUBOR fetch/merge (keep previous refs). */
  skipBubor?: boolean
  /** Offline MNB Inflation Report fixture directory (ADR 0061). */
  mnbInflationReportDir?: string
  /** Skip MNB Inflation Report fetch/merge (keep previous refs). */
  skipMnbInflationReport?: boolean
  /**
   * Offline directory with hub.html + yearly XLSX files (ADR 0046 tests).
   * When omitted with fixture ÁKK / skip, previous settlement-calendar refs are kept.
   * Live runs always fetch the MNB hub + XLSX (hard-fail).
   */
  settlementCalendarDir?: string
  /**
   * Explicit **required** year list for settlement-calendar fetch (tests).
   * When set, every listed year hard-fails if missing and optional years are
   * empty. When omitted, defaults are required `[current−1, current]` and
   * optional `[current+1, …tipYears]` (soft-skip missing optional; tip kept).
   */
  settlementCalendarYears?: number[]
  /** Skip only settlement-calendar fetch/merge (keep previous refs). */
  skipSettlementCalendar?: boolean
  /**
   * Europe/Budapest YYYY-MM-DD for WebKincstár PDFs. Defaults to yesterday.
   * Ignored when `webkincstarDatums` is non-empty (ROADMAP §6m historical loop).
   */
  webkincstarDatum?: string
  /**
   * Explicit multi-day WebKincstár fetch list (ROADMAP §6m). When set, replaces
   * the default yesterday + lookback (and single `--datum`) selection.
   */
  webkincstarDatums?: string[]
  /**
   * Subset of WebKincstár reports to fetch (defaults to full ADR 0039 / 0042 list).
   * Operator one-shot §6m CLI may pass a subset (e.g. `_20633_arfolyam_mak` only).
   */
  webkincstarReports?: readonly WebkincstarReportName[]
  /**
   * Offline pre-extracted `pdftotext -layout` texts keyed by report name (tests).
   * When set with fixture ÁKK, skips live WebKincstár POST.
   */
  webkincstarTextByReport?: Partial<Record<WebkincstarReportName, string>>
  /** Skip WebKincstár fetch/overlay (keep previous price calendar). */
  skipWebkincstar?: boolean
  /**
   * Offline getPublicOfferings envelopes keyed by offering family (tests).
   * When set with fixture ÁKK, skips live offering listing fetch.
   */
  offeringEnvelopesByFamily?: Partial<Record<OfferingFamilyCode, AkkEnvelope>>
  /**
   * Offline backfill listing envelopes (tests). Live runs fetch a second page
   * when the tip archive has a contiguous success frontier for the family.
   */
  offeringBackfillEnvelopesByFamily?: Partial<Record<OfferingFamilyCode, AkkEnvelope>>
  /** Skip offering listing/merge (keep previous offerings/archive). */
  skipOfferings?: boolean
  /**
   * Offline getCashflow envelopes keyed by series id (tests).
   * When set with fixture ÁKK, skips live cashflow GETs for those ids.
   */
  cashflowEnvelopesBySeriesId?: Record<string, AkkEnvelope>
  /** Skip getCashflow queue/fetch (keep previous cashflows/archive). */
  skipCashflows?: boolean
  /**
   * Offline pre-extracted `pdftotext -layout` texts keyed by offering path UUID (tests).
   * When set, skips live Poppler extract for that UUID after download (WebKincstár-style).
   */
  offeringPdfTextByUuid?: Record<string, string>
  /**
   * When true, ISSUE archive rows with sticky `parse_failed` re-enter the PDF
   * download queue (operator recovery after a parser fix). Also honored via
   * `MARKET_REPARSE_PARSE_FAILED=1`.
   */
  reparseParseFailed?: boolean
  /**
   * ADR 0050 cutover: clear tip offering calendars that lack a known
   * `paymentDatesSource` (`pdf-table` | `getCashflow`). Also honored via
   * `MARKET_INVALIDATE_WORDING_CALENDARS=1`.
   */
  invalidateWordingCalendars?: boolean
  /**
   * Force tip WK-origin promote/rename-merge this run (ADR 0048 cutover).
   * Default ingest already promotes; also honored via `MARKET_PROMOTE_WK_ORIGIN=1`.
   */
  promoteWkOrigin?: boolean
  fetchImpl?: typeof fetch
  generatedAt?: string
}

export interface IngestReport extends MergeResult {
  root: string
  marketRoot: string
  dualSource: boolean
  retailInterestUpdated: boolean
  /** True when live retailInterest fetch failed and previous coupons were kept. */
  retailInterestSoftFailed: boolean
  inflationUpdated: boolean
  buborUpdated: boolean
  mnbInflationReportUpdated: boolean
  mnbInflationReportSoftFailed: boolean
  settlementCalendarUpdated: boolean
  webkincstarUpdated: boolean
  /** True when WebKincstár soft-failed and calendar recorded fetch_failed. */
  webkincstarSoftFailed: boolean
  offeringsUpdated: boolean
  /** True when offering listing soft-failed and previous offerings were kept. */
  offeringsSoftFailed: boolean
  /** PDF downloads completed this run (unknown + incomplete refresh; 0 on quiet days). */
  offeringPdfsDownloaded: number
  /** Unknown docs left as pending_download due to the per-family cap. */
  offeringPdfsPending: number
  /** PDF downloads that hashed but failed transcription this run. */
  offeringPdfsParseFailed: number
  /** PDF downloads classified as no-schedule (KÖZLEMÉNY / amendment) this run. */
  offeringPdfsSkippedNoSchedule: number
  /** Incomplete transcribed series candidates queued for leftover-slot refresh. */
  offeringPdfsRefreshQueued: number
  /** Refresh candidates actually downloaded this run (subset of offeringPdfsDownloaded). */
  offeringPdfsRefreshDownloaded: number
  /** WebKincstár (report, datum) rows appended as fetch_failed this run. */
  webkincstarFetchFailedDays: number
  /**
   * True when this run included §6m historical WK datums — either because the
   * offering-archive gate opened scheduled historical, or because the operator
   * passed explicit `webkincstarDatums` (CLI bypass). Not the same as “gate open.”
   */
  webkincstarHistoricalEnabled: boolean
  /** True when the offering-archive depth gate alone would enable scheduled historical. */
  webkincstarHistoricalGateOpen: boolean
  /** Datums selected for WebKincstár fetch this run (tip ∪ historical when gated). */
  webkincstarDatumsFetched: string[]
  /** Sum of overlay soft-skipped unmatched quotes across fetched datums. */
  webkincstarOverlaySkipped: number
  /** Unique soft-skipped WK series (family/id) across fetched datums. */
  webkincstarOverlaySkippedSeries: WebkincstarSkippedSeriesRef[]
  /** Unique WK-origin series stubs invented this run (ADR 0048 historical invent). */
  webkincstarSeriesInvented: number
  /** Unique invented WK series (family/id) across fetched datums. */
  webkincstarSeriesInventedSeries: WebkincstarSkippedSeriesRef[]
  /** Unique ÁKK-resolved series attached during WK hist overlay (resolve-before-invent). */
  akkResolvedSeries: number
  /** Extra getSecurityWithOutstanding GETs used for resolve this run. */
  akkResolveExtraGets: number
  /** Tip WK-origin same-id promotes this run. */
  wkOriginPromotedSameId: number
  /** Tip WK-origin rename-merges this run. */
  wkOriginRenamedMerged: number
  /** Tip WK-origin resolve misses this run. */
  wkOriginResolveMiss: number
  /** Tip WK-origin soft-fail / budget-exhausted resolves this run. */
  wkOriginSoftFail: number
  /**
   * Oldest (deepest) contiguous tip-success frontier across families (or null).
   * Archive-depth metric for tip transcription progress — not listing discovery.
   */
  offeringBackfillFrontier: string | null
  /** Series/type holders for {@link offeringBackfillFrontier}. */
  offeringBackfillFrontierHolders: OfferingFrontierHolder[]
  /**
   * Newest (shallowest) contiguous tip-success frontier across families
   * (or null). Gate-readiness metric — scheduled WK historical needs this ≤ asOf−90.
   */
  offeringGateFrontier: string | null
  /** Series/type holders for {@link offeringGateFrontier}. */
  offeringGateFrontierHolders: OfferingFrontierHolder[]
  /**
   * Per-family listing discovery cursors after this run (backfill progress).
   * Null when offerings were skipped or soft-failed before merge.
   */
  offeringListingDiscovery: Partial<
    Record<OfferingFamilyCode, OfferingListingDiscoveryState>
  > | null
  /** Series transcribed from PDFs this run (successful). */
  offeringPdfsTranscribedSeries: OfferingPdfSeriesRef[]
  /** Series whose PDF parse failed this run. */
  offeringPdfsParseFailedSeries: OfferingPdfSeriesRef[]
  /** Cashflow queue: newly enqueued tip series this run. */
  cashflowsEnqueued: number
  /** Cashflow GETs completed successfully this run. */
  cashflowsFetched: number
  /** Cashflow GETs that soft-failed this run. */
  cashflowsFailed: number
  /** Remaining pending + fetch_failed after this run. */
  cashflowsBacklog: number
  /** ADR 0050: tip offerings cleared of unknown-source calendars this run. */
  wordingCalendarsCleared: number
  /** ADR 0050: offerings whose paymentDates were upserted from getCashflow. */
  cashflowCalendarsRestored: number
  /** Series skipped as no-schedule this run (includes resource type). */
  offeringPdfsSkippedSeries: OfferingPdfSeriesRef[]
  /** Tip listing / queue / PDF progress (Actions summary). */
  offeringTip: OfferingSourceProgress
  /** Backfill listing / queue / PDF progress (Actions summary). */
  offeringBackfill: OfferingSourceProgress
  /** Archive-only / listing-absent PDF outcomes (Actions summary). */
  offeringUnattributed: OfferingSourceProgress
}

function emptyAllampapirSnapshot(): NormalizedSnapshot {
  return { asOf: null, byFamily: emptyNormalizedByFamily() }
}

/** Fetch (optional) → normalize → combine → WebKincstár overlay → merge → validate → write. */
export async function ingestMarketData(options: IngestOptions): Promise<IngestReport> {
  let catalog = options.catalog
  let networkRates = options.networkRates
  const generatedAt = options.generatedAt ?? new Date().toISOString()
  const offlineAkk = Boolean(options.catalog && options.networkRates)

  if (!catalog || !networkRates) {
    const fetched = await fetchAkkSnapshots({
      rawDir: path.join(options.rawDir, 'akk'),
      fetchImpl: options.fetchImpl
    })
    catalog = fetched.catalog
    networkRates = fetched.networkRates
  }

  const akkSnapshot = normalizeAkkSnapshots(catalog, networkRates, {
    requireFamilies: false
  })
  const akkResolveIndex: AkkCatalogResolveIndex = buildAkkCatalogResolveIndex(catalog)
  const akkResolveBudget: AkkResolveBudget = createAkkResolveBudget()
  const akkResolvedSeriesByKey = new Map<string, WebkincstarSkippedSeriesRef>()

  let allampapirSnapshot: NormalizedSnapshot
  let allampapirSession: CsrfSession | undefined
  /** Raw prices envelopes for ktv FIX coupon seed (coupon_val); optional. */
  let allampapirPricesByPaper: Record<string, unknown> | null = options.allampapirPrices ?? null
  if (options.allampapirPrices) {
    allampapirSnapshot = normalizeAllampapirSnapshots(options.allampapirPrices)
  } else if (options.skipAllampapir || offlineAkk) {
    // Offline ÁKK-only fixtures: empty treasury side; combine still enforces required families.
    allampapirSnapshot = emptyAllampapirSnapshot()
  } else {
    const fetched = await fetchAllampapirSnapshots({
      rawDir: path.join(options.rawDir, 'allampapir'),
      fetchImpl: options.fetchImpl
    })
    allampapirSnapshot = normalizeAllampapirSnapshots(fetched.pricesByPaper)
    allampapirSession = fetched.session
    allampapirPricesByPaper = fetched.pricesByPaper as Record<string, unknown>
  }

  let retail = await resolveRetailInterestUpdate({
    rawDir: options.rawDir,
    generatedAt,
    offlineAkk,
    retailInterestEnvelope: options.retailInterestEnvelope,
    skipRetailInterest: options.skipRetailInterest,
    skipAllampapir: options.skipAllampapir,
    allampapirSession,
    fetchImpl: options.fetchImpl
  })

  const inflationUpdate = await resolveInflationUpdate({
    rawDir: options.rawDir,
    generatedAt,
    offlineAkk,
    inflationCsvPath: options.inflationCsvPath,
    inflationCsvBytes: options.inflationCsvBytes,
    skipInflation: options.skipInflation,
    fetchImpl: options.fetchImpl
  })

  const mnbInflationReportStage = await resolveMnbInflationReportUpdate({
    rawDir: options.rawDir,
    generatedAt,
    offlineAkk,
    skipMnbInflationReport: options.skipMnbInflationReport,
    mnbInflationReportDir: options.mnbInflationReportDir,
    fetchImpl: options.fetchImpl
  })

  const buborUpdate = await resolveBuborUpdate({
    rawDir: options.rawDir,
    generatedAt,
    offlineAkk,
    buborXlsPath: options.buborXlsPath,
    buborXlsBytes: options.buborXlsBytes,
    skipBubor: options.skipBubor,
    fetchImpl: options.fetchImpl
  })

  const combined = combineSnapshots(akkSnapshot, allampapirSnapshot)
  const previousLoaded = await loadMarketTree(options.previousRoot ?? options.root)

  const promoted = await promoteWkOriginTip({
    previousLoaded,
    catalog,
    combinedAsOf: combined.snapshot.asOf,
    akkResolveIndex,
    akkResolveBudget,
    promoteWkOrigin: options.promoteWkOrigin,
    fetchImpl: options.fetchImpl
  })
  const previous = promoted.previous

  const settlementCalendarUpdate = await resolveSettlementCalendarUpdate({
    rawDir: options.rawDir,
    generatedAt,
    offlineAkk,
    previous,
    settlementCalendarDir: options.settlementCalendarDir,
    settlementCalendarYears: options.settlementCalendarYears,
    skipSettlementCalendar: options.skipSettlementCalendar,
    fetchImpl: options.fetchImpl
  })

  retail = applyEmptyRetailInterestSoftFail(
    retail.retailInterestUpdate,
    retail.retailInterestSoftFailed,
    previous
  )

  const webkincstar = await runWebkincstarStage({
    rawDir: options.rawDir,
    generatedAt,
    offlineAkk,
    previous,
    combinedSnapshot: combined.snapshot,
    mergeSnapshotInput: combined.snapshot,
    akkResolveIndex,
    akkResolveBudget,
    akkResolvedSeriesByKey,
    webkincstarDatum: options.webkincstarDatum,
    webkincstarDatums: options.webkincstarDatums,
    webkincstarReports: options.webkincstarReports,
    webkincstarTextByReport: options.webkincstarTextByReport,
    skipWebkincstar: options.skipWebkincstar,
    fetchImpl: options.fetchImpl
  })

  const offerings = await runOfferingsStage({
    rawDir: options.rawDir,
    generatedAt,
    offlineAkk,
    previous,
    catalog,
    combinedSnapshot: combined.snapshot,
    allampapirPricesByPaper,
    offeringEnvelopesByFamily: options.offeringEnvelopesByFamily,
    offeringBackfillEnvelopesByFamily: options.offeringBackfillEnvelopesByFamily,
    offeringPdfTextByUuid: options.offeringPdfTextByUuid,
    skipOfferings: options.skipOfferings,
    reparseParseFailed: options.reparseParseFailed,
    invalidateWordingCalendars: options.invalidateWordingCalendars,
    fetchImpl: options.fetchImpl
  })

  const cashflow = await runCashflowStage({
    rawDir: options.rawDir,
    generatedAt,
    offlineAkk,
    previous,
    mergeSnapshotInput: webkincstar.mergeSnapshotInput,
    offeringsByFamily: offerings.offeringsByFamily,
    couponUpsertsByFamily: offerings.couponUpsertsByFamily,
    cashflowEnvelopesBySeriesId: options.cashflowEnvelopesBySeriesId,
    skipCashflows: options.skipCashflows,
    invalidateWordingCalendars: offerings.invalidateWordingCalendars,
    fetchImpl: options.fetchImpl
  })

  const offeringsUpdated = offerings.offeringsUpdated || cashflow.offeringsUpdated
  const offeringsByFamily = cashflow.offeringsByFamily
  const couponUpsertsByFamily = cashflow.couponUpsertsByFamily

  // Dual-source or WebKincstár overlay may rewrite same settleDate vs prior tip.
  const mergeOptions: Parameters<typeof mergeSnapshot>[2] = {
    generatedAt,
    allowSameDayRewrite: combined.dualSource || webkincstar.webkincstarHasQuotes
  }
  if (retail.retailInterestUpdate !== undefined) {
    mergeOptions.retailInterest = retail.retailInterestUpdate
  }
  if (inflationUpdate !== undefined) {
    mergeOptions.inflation = inflationUpdate
  }
  if (buborUpdate !== undefined) {
    mergeOptions.bubor = buborUpdate
  }
  if (mnbInflationReportStage.update !== undefined) {
    mergeOptions.mnbInflationReport = mnbInflationReportStage.update
  }
  if (settlementCalendarUpdate !== undefined) {
    mergeOptions.settlementCalendar = settlementCalendarUpdate
  }
  if (webkincstar.priceCalendarUpdate !== undefined) {
    mergeOptions.priceCalendar = webkincstar.priceCalendarUpdate
  }
  if (offeringsByFamily !== undefined) {
    mergeOptions.offeringsByFamily = offeringsByFamily
  }
  if (offerings.offeringArchiveUpdate !== undefined) {
    mergeOptions.offeringArchive = offerings.offeringArchiveUpdate
  }
  if (offerings.seriesSaleWindows !== undefined) {
    mergeOptions.seriesSaleWindows = offerings.seriesSaleWindows
  }
  if (
    offerings.seriesIdentityEnrichments !== undefined &&
    offerings.seriesIdentityEnrichments.length > 0
  ) {
    mergeOptions.seriesIdentityEnrichments = offerings.seriesIdentityEnrichments
  }
  if (couponUpsertsByFamily !== undefined) {
    mergeOptions.couponUpsertsByFamily = couponUpsertsByFamily
  }
  if (cashflow.cashflowUpsertsByFamily !== undefined) {
    mergeOptions.cashflowUpsertsByFamily = cashflow.cashflowUpsertsByFamily
  }
  if (cashflow.cashflowArchiveUpdate !== undefined) {
    mergeOptions.cashflowArchive = cashflow.cashflowArchiveUpdate
  }
  const merged = mergeSnapshot(previous, webkincstar.mergeSnapshotInput, mergeOptions)
  validateMarketTree(merged.tree)

  if (merged.changed) {
    await writeMarketTree(options.root, merged.tree)
    const written = await loadMarketTree(options.root)
    validateMarketTree(written)
  }

  return {
    ...merged,
    root: options.root,
    marketRoot: marketRoot(options.root),
    dualSource: combined.dualSource,
    retailInterestUpdated: retail.retailInterestUpdate !== undefined,
    retailInterestSoftFailed: retail.retailInterestSoftFailed,
    inflationUpdated: inflationUpdate !== undefined,
    buborUpdated: buborUpdate !== undefined,
    mnbInflationReportUpdated: mnbInflationReportStage.update !== undefined,
    mnbInflationReportSoftFailed: mnbInflationReportStage.softFailed,
    settlementCalendarUpdated: settlementCalendarUpdate !== undefined,
    webkincstarUpdated:
      webkincstar.priceCalendarUpdate !== undefined || webkincstar.webkincstarHasQuotes,
    webkincstarSoftFailed: webkincstar.webkincstarSoftFailed,
    offeringsUpdated,
    offeringsSoftFailed: offerings.offeringsSoftFailed,
    offeringPdfsDownloaded: offerings.offeringPdfsDownloaded,
    offeringPdfsPending: offerings.offeringPdfsPending,
    offeringPdfsParseFailed: offerings.offeringPdfsParseFailed,
    offeringPdfsSkippedNoSchedule: offerings.offeringPdfsSkippedNoSchedule,
    offeringPdfsRefreshQueued: offerings.offeringPdfsRefreshQueued,
    offeringPdfsRefreshDownloaded: offerings.offeringPdfsRefreshDownloaded,
    webkincstarFetchFailedDays: webkincstar.webkincstarFetchFailedDays,
    webkincstarHistoricalEnabled: webkincstar.webkincstarHistoricalEnabled,
    webkincstarHistoricalGateOpen: webkincstar.webkincstarHistoricalGateOpen,
    webkincstarDatumsFetched: webkincstar.webkincstarDatumsFetched,
    webkincstarOverlaySkipped: webkincstar.webkincstarOverlaySkipped,
    webkincstarOverlaySkippedSeries: webkincstar.webkincstarOverlaySkippedSeries,
    webkincstarSeriesInvented: webkincstar.webkincstarSeriesInvented,
    webkincstarSeriesInventedSeries: webkincstar.webkincstarSeriesInventedSeries,
    akkResolvedSeries: webkincstar.akkResolvedSeries,
    akkResolveExtraGets: akkResolveBudget.usedGets,
    wkOriginPromotedSameId: promoted.wkOriginPromotedSameId,
    wkOriginRenamedMerged: promoted.wkOriginRenamedMerged,
    wkOriginResolveMiss: promoted.wkOriginResolveMiss,
    wkOriginSoftFail: promoted.wkOriginSoftFail,
    offeringBackfillFrontier: webkincstar.offeringBackfillFrontier,
    offeringBackfillFrontierHolders: webkincstar.offeringBackfillFrontierHolders,
    offeringGateFrontier: webkincstar.offeringGateFrontier,
    offeringGateFrontierHolders: webkincstar.offeringGateFrontierHolders,
    offeringListingDiscovery: offerings.offeringListingDiscovery,
    offeringPdfsTranscribedSeries: offerings.offeringPdfsTranscribedSeries,
    offeringPdfsParseFailedSeries: offerings.offeringPdfsParseFailedSeries,
    offeringPdfsSkippedSeries: offerings.offeringPdfsSkippedSeries,
    offeringTip: offerings.offeringTip,
    offeringBackfill: offerings.offeringBackfill,
    offeringUnattributed: offerings.offeringUnattributed,
    cashflowsEnqueued: cashflow.cashflowsEnqueued,
    cashflowsFetched: cashflow.cashflowsFetched,
    cashflowsFailed: cashflow.cashflowsFailed,
    cashflowsBacklog: cashflow.cashflowsBacklog,
    wordingCalendarsCleared: cashflow.wordingCalendarsCleared,
    cashflowCalendarsRestored: cashflow.cashflowCalendarsRestored
  }
}

/** @deprecated Use ingestMarketData */
export const publishMarketData = ingestMarketData
export type PublishOptions = IngestOptions
export type PublishReport = IngestReport
