import {
  buildAkkCatalogResolveIndex,
  createAkkResolveBudget,
  isAkkResolveDeferred,
  resolveAkkSecurityByLabel,
  type AkkCatalogResolveIndex,
  type AkkResolveBudget
} from './akk-security-resolve.ts'
import { combineSnapshots } from './combine.ts'
import {
  applyWebkincstarQuotes,
  listUnmatchedWebkincstarInstruments
} from './combine-webkincstar.ts'
import { fetchAkkSnapshots } from './fetch-akk.ts'
import { fetchAkkCashflow } from './fetch-akk-cashflow.ts'
import {
  cashflowArchiveBacklogCount,
  collectAkkCashflowTipSeriesRefs,
  markCashflowFetchFailed,
  markCashflowFetched,
  selectCashflowFetches,
  syncCashflowArchiveFromTipSeries
} from './cashflow-queue.ts'
import { cashflowFileFromEnvelope } from './normalize-cashflow.ts'
import {
  cashflowHasDefinedInterestRates,
  collectCashflowCouponUpserts,
  couponsFileFromAkkCashflow,
  mergeCouponUpsertsPreferring
} from './cashflow-coupons.ts'
import { promoteWkOriginSeries } from './promote-wk-origin.ts'
import { fetchAkkOfferingListings } from './fetch-akk-offerings.ts'
import { CsrfSession, fetchAllampapirSnapshots } from './fetch-allampapir.ts'
import { fetchKshInflationCsv } from './fetch-ksh-inflation.ts'
import { fetchMnbBuborXls } from './fetch-mnb-bubor.ts'
import {
  discoverSettlementCalendarFiles,
  fetchMnbSettlementCalendars,
  pickLatestSettlementCalendarFile
} from './fetch-mnb-settlement-calendar.ts'
import { fetchRetailInterestSnapshots } from './fetch-retail-interest.ts'
import {
  budapestTodayIso,
  budapestYesterdayIso,
  fetchWebkincstarSnapshots,
  mergeWebkincstarFetchDatums,
  resolveWebkincstarHistoricalBackfillDatums,
  resolveWebkincstarLookbackDatums
} from './fetch-webkincstar.ts'
import {
  offeringSuccessFrontierExtremes,
  shouldEnableWebkincstarHistoricalBackfill,
  type OfferingFrontierHolder
} from './offering-archive-frontier.ts'
import {
  bucketOfferingResourceType,
  emptyOfferingSourceProgress,
  type OfferingPdfSeriesRef,
  type OfferingSourceProgress,
  type WebkincstarSkippedSeriesRef
} from './ci-ingest-summary.ts'
import type { PriceCalendarDay } from './normalize-webkincstar.ts'
import { loadMarketTree, marketRoot, writeMarketTree } from './io.ts'
import { mergeSnapshot, type MergeResult } from './merge.ts'
import { fetchOfferingPdfsForListings } from './fetch-offering-pdf.ts'
import {
  archiveDocumentFromListing,
  diffOfferingsAgainstArchive,
  isOfferingPdfEligible,
  normalizeOfferingEnvelope,
  offeringListingSourceByUuid,
  offeringStubFromListing,
  resolveOfferingListingSource,
  type OfferingListingSource,
  type NormalizedOfferingListingRow
} from './normalize-offerings.ts'
import {
  mergeOfferingsState,
  type SeriesIdentityEnrichment
} from './merge-offerings.ts'
import { OFFERING_FAMILIES, type OfferingFamilyCode } from './offering-families.ts'
import { couponsFileFromMakPaymentTable } from './mak-offering-coupons.ts'
import { couponsFileFromMappPaymentTable } from './mapp-offering-coupons.ts'
import { collectKtvFixCouponSeeds } from './ktv-fix-coupon-seed.ts'
import { collectOfferingPdfRefreshCandidates } from './offering-pdf-refresh.ts'
import {
  applyCashflowCalendarsToOfferings,
  clearUnknownSourceOfferingCalendars
} from './offering-calendars.ts'
import {
  classifyOfferingPdfText,
  extractIssueDate,
  parseOfferingPdfText
} from './parse-offering-pdf.ts'
import { pdfBytesToTextLayout } from './pdf-text.ts'
import { priceCalendarFileFromDays } from './merge-price-calendar.ts'
import { normalizeAkkSnapshots } from './normalize.ts'
import { normalizeAllampapirSnapshots } from './normalize-allampapir.ts'
import { normalizeKshInflationCsv } from './normalize-ksh-inflation.ts'
import { normalizeMnbBuborXls } from './normalize-mnb-bubor.ts'
import { normalizeSettlementCalendars } from './normalize-mnb-settlement-calendar.ts'
import { normalizeRetailInterestEnvelope } from './normalize-retail-interest.ts'
import {
  fetchFailedCalendarDays,
  normalizeWebkincstarReports
} from './normalize-webkincstar.ts'
import {
  emptyNormalizedByFamily,
  FAMILIES,
  type AkkEnvelope,
  type AllampapirEnvelope,
  type FamilyCode,
  type BuborFile,
  type InflationFile,
  type NormalizedSnapshot,
  type CashflowArchiveFile,
  type CashflowFile,
  type CouponsFile,
  type OfferingArchiveFile,
  type OfferingFile,
  type OfferingListingDiscoveryState,
  type PriceCalendarFile,
  type RetailInterestFile,
  MAX_CASHFLOW_FETCHES_PER_RUN,
  type SaleWindow,
  type SeriesRecord,
  type SettlementCalendarFile
} from './types.ts'
import { validateMarketTree } from './validate.ts'
import { WEBKINCSTAR_REPORTS, type WebkincstarReportName } from './webkincstar-reports.ts'
import { readFile } from 'node:fs/promises'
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

function logRetailInterestSoftFail(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err)
  console.error(
    `[market-data] retailInterest soft-fail; keeping previous coupons and continuing price publish: ${message}`
  )
}

function logWebkincstarSoftFail(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err)
  console.error(
    `[market-data] WebKincstár soft-fail; recording fetch_failed calendar when possible and continuing dual-source publish: ${message}`
  )
}

function logOfferingsSoftFail(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err)
  console.error(
    `[market-data] offerings soft-fail; keeping previous offerings/archive and continuing price publish: ${message}`
  )
}

/**
 * Soft-fail calendar stubs must not conflict with an existing (report, datum) row
 * (priced / no_price / prior fetch_failed). Append only keys that are still absent
 * so a later PDF outage cannot MergeError the whole ingest (ADR 0039 "when possible").
 */
function fetchFailedCalendarDaysAppendable(
  datum: string,
  reports: readonly WebkincstarReportName[],
  previousCalendar: PriceCalendarFile | null | undefined
): ReturnType<typeof fetchFailedCalendarDays> {
  const candidates = fetchFailedCalendarDays(datum, reports)
  if (!previousCalendar?.days?.length) return candidates
  const existing = new Set(
    previousCalendar.days.map((d) => `${d.report}\0${d.datum}`)
  )
  return candidates.filter((d) => !existing.has(`${d.report}\0${d.datum}`))
}

function previousSeriesForJoin(
  previous: Awaited<ReturnType<typeof loadMarketTree>>
): Array<{ family: FamilyCode; series: SeriesRecord }> {
  const out: Array<{ family: FamilyCode; series: SeriesRecord }> = []
  for (const family of FAMILIES) {
    for (const series of previous.families[family].series.series) {
      out.push({ family, series })
    }
  }
  return out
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

  /** undefined = keep previous; file = replace (including empty rows). */
  let retailInterestUpdate: RetailInterestFile | undefined
  let retailInterestSoftFailed = false
  if (options.retailInterestEnvelope) {
    retailInterestUpdate = normalizeRetailInterestEnvelope(options.retailInterestEnvelope, {
      generatedAt
    })
  } else if (!options.skipRetailInterest && !options.skipAllampapir && !offlineAkk) {
    try {
      const fetched = await fetchRetailInterestSnapshots({
        rawDir: path.join(options.rawDir, 'allampapir'),
        fetchImpl: options.fetchImpl,
        session: allampapirSession
      })
      retailInterestUpdate = normalizeRetailInterestEnvelope(fetched.envelope, { generatedAt })
    } catch (err) {
      // Soft-fail: kamatok outage must not block ÁKK / price publishes (ADR 0036).
      logRetailInterestSoftFail(err)
      retailInterestSoftFailed = true
    }
  }

  /** undefined = keep previous; file = append-first merge. */
  let inflationUpdate: InflationFile | undefined
  if (options.inflationCsvBytes) {
    inflationUpdate = normalizeKshInflationCsv(options.inflationCsvBytes, { generatedAt })
  } else if (options.inflationCsvPath) {
    const bytes = new Uint8Array(await readFile(options.inflationCsvPath))
    inflationUpdate = normalizeKshInflationCsv(bytes, { generatedAt })
  } else if (!options.skipInflation && !offlineAkk) {
    // Live / non-fixture runs: hard-fail on KSH fetch or normalize (ADR 0037).
    const fetched = await fetchKshInflationCsv({
      rawDir: path.join(options.rawDir, 'ksh'),
      fetchImpl: options.fetchImpl
    })
    inflationUpdate = normalizeKshInflationCsv(fetched.csvBytes, {
      generatedAt,
      csvUrl: fetched.csvUrl
    })
  }

  /** undefined = keep previous; file = append-first merge. */
  let buborUpdate: BuborFile | undefined
  if (options.buborXlsBytes) {
    buborUpdate = normalizeMnbBuborXls(options.buborXlsBytes, { generatedAt })
  } else if (options.buborXlsPath) {
    const bytes = new Uint8Array(await readFile(options.buborXlsPath))
    buborUpdate = normalizeMnbBuborXls(bytes, { generatedAt })
  } else if (!options.skipBubor && !offlineAkk) {
    // Live / non-fixture runs: hard-fail on MNB fetch or normalize (ADR 0045).
    const fetched = await fetchMnbBuborXls({
      rawDir: path.join(options.rawDir, 'mnb'),
      fetchImpl: options.fetchImpl
    })
    buborUpdate = normalizeMnbBuborXls(fetched.xlsBytes, {
      generatedAt,
      xlsUrl: fetched.xlsUrl
    })
  }

  const combined = combineSnapshots(akkSnapshot, allampapirSnapshot)
  const previousLoaded = await loadMarketTree(options.previousRoot ?? options.root)

  // Tip cutover before WK overlay / merge so joins see ÁKK-canonical ids (ADR 0048).
  const forcePromote =
    options.promoteWkOrigin === true || process.env.MARKET_PROMOTE_WK_ORIGIN === '1'
  let wkOriginPromotedSameId = 0
  let wkOriginRenamedMerged = 0
  let wkOriginResolveMiss = 0
  let wkOriginSoftFail = 0
  let previous = previousLoaded
  {
    const hasWkOrigin = FAMILIES.some((family) =>
      previousLoaded.families[family].series.series.some(
        (s) => s.identitySource === 'webkincstar.allamkincstar.gov.hu'
      )
    )
    if (hasWkOrigin || forcePromote) {
      const tipClone = structuredClone(previousLoaded)
      const promote = await promoteWkOriginSeries(tipClone, {
        resolve: (label, preferredFamily) =>
          resolveAkkSecurityByLabel(label, {
            index: akkResolveIndex,
            budget: akkResolveBudget,
            preferredFamily,
            asOf: combined.snapshot.asOf ?? tipClone.manifest?.asOf ?? null,
            fetchImpl: options.fetchImpl
          })
      })
      previous = promote.tree
      wkOriginPromotedSameId = promote.counters.promotedSameId
      wkOriginRenamedMerged = promote.counters.renamedMerged
      wkOriginResolveMiss = promote.counters.resolveMiss
      wkOriginSoftFail = promote.counters.softFail
      if (
        promote.remaps.length > 0 ||
        promote.counters.promotedSameId > 0 ||
        promote.counters.softFail > 0
      ) {
        console.error(
          `[market-data] WK-origin tip cutover: sameId=${promote.counters.promotedSameId} renameMerge=${promote.counters.renamedMerged} miss=${promote.counters.resolveMiss} softFail=${promote.counters.softFail}` +
            (promote.remaps.length
              ? `; remaps=${promote.remaps.map((r) => `${r.family}:${r.fromId}→${r.toId}`).join(',')}`
              : '')
        )
      }
    }
  }

  /** undefined = keep previous; file = year-replace merge (ADR 0046). */
  let settlementCalendarUpdate: SettlementCalendarFile | undefined
  if (!options.skipSettlementCalendar) {
    const tipYears = previous.settlementCalendar?.years.map((y) => y.year) ?? []
    const currentYear = Number(budapestTodayIso().slice(0, 4))
    // Required: current + prior year (must be on hub). Optional: next year + tip years
    // not already required — missing optional years soft-skip so tip blocks stay (ADR 0046).
    const requiredYears =
      options.settlementCalendarYears ?? [currentYear - 1, currentYear]
    const optionalYears = options.settlementCalendarYears
      ? []
      : [...new Set([currentYear + 1, ...tipYears])].filter((y) => !requiredYears.includes(y))

    if (options.settlementCalendarDir) {
      const hubHtml = await readFile(
        path.join(options.settlementCalendarDir, 'hub.html'),
        'utf8'
      )
      const xlsxByFileName: Record<string, Uint8Array> = {}
      const discovered = discoverSettlementCalendarFiles(hubHtml)
      const wantYears = [...new Set([...requiredYears, ...optionalYears])]
      for (const year of wantYears) {
        const pick = pickLatestSettlementCalendarFile(discovered, year)
        if (!pick) continue
        const bytes = new Uint8Array(
          await readFile(path.join(options.settlementCalendarDir, pick.fileName))
        )
        xlsxByFileName[pick.fileName] = bytes
      }
      const fetched = await fetchMnbSettlementCalendars({
        rawDir: path.join(options.rawDir, 'mnb-settlement'),
        requiredYears,
        optionalYears,
        hubHtml,
        xlsxByFileName,
        fetchImpl: options.fetchImpl
      })
      settlementCalendarUpdate = normalizeSettlementCalendars(fetched.fetched, {
        generatedAt,
        hubUrl: fetched.hubUrl
      })
    } else if (!offlineAkk) {
      // Live / non-fixture runs: hard-fail hub/required years / normalize; optional soft-skip.
      const fetched = await fetchMnbSettlementCalendars({
        rawDir: path.join(options.rawDir, 'mnb-settlement'),
        requiredYears,
        optionalYears,
        fetchImpl: options.fetchImpl
      })
      settlementCalendarUpdate = normalizeSettlementCalendars(fetched.fetched, {
        generatedAt,
        hubUrl: fetched.hubUrl
      })
    }
  }

  // Empty successful live retailInterest is treated like soft-fail: keep previous coupons
  // unless this is an intentional full wipe (previous also had no coupons / no retail).
  if (retailInterestUpdate !== undefined && retailInterestUpdate.rows.length === 0) {
    const previousHadCoupons = FAMILIES.some(
      (family) => Object.keys(previous.families[family].coupons).length > 0
    )
    const previousHadRetail = Boolean(previous.retailInterest?.rows?.length)
    if (previousHadCoupons || previousHadRetail) {
      logRetailInterestSoftFail(
        new Error('retailInterest returned zero rows; keeping previous coupons/offered')
      )
      retailInterestSoftFailed = true
      retailInterestUpdate = undefined
    }
  }

  /** undefined = keep previous calendar; file = append-first merge. */
  let priceCalendarUpdate: PriceCalendarFile | undefined
  let webkincstarSoftFailed = false
  let webkincstarHasQuotes = false
  let webkincstarFetchFailedDays = 0
  let webkincstarOverlaySkipped = 0
  const webkincstarOverlaySkippedSeriesByKey = new Map<string, WebkincstarSkippedSeriesRef>()
  const webkincstarSeriesInventedByKey = new Map<string, WebkincstarSkippedSeriesRef>()
  let mergeSnapshotInput = combined.snapshot

  const webkincstarReports = options.webkincstarReports ?? WEBKINCSTAR_REPORTS
  const webkincstarPrimaryDatum = options.webkincstarDatum ?? budapestYesterdayIso()
  const frontierExtremes = offeringSuccessFrontierExtremes(previous.offeringArchive)
  const offeringBackfillFrontier = frontierExtremes.deepest?.published ?? null
  const offeringBackfillFrontierHolders = frontierExtremes.deepest?.holders ?? []
  const offeringGateFrontier = frontierExtremes.shallowest?.published ?? null
  const offeringGateFrontierHolders = frontierExtremes.shallowest?.holders ?? []
  // Explicit multi-day list (§6m CLI) wins; else single --datum; else tip path
  // (yesterday + ≤3 weekday lookback). Scheduled §6m historical window merges
  // only when every family’s shallowest contiguous success frontier is deep
  // enough; otherwise historical stays off. Operator bypass = explicit datums.
  const explicitWebkincstarDatums =
    Array.isArray(options.webkincstarDatums) && options.webkincstarDatums.length > 0
  const offeringGateOpen = shouldEnableWebkincstarHistoricalBackfill({
    archive: previous.offeringArchive,
    asOf: combined.snapshot.asOf ?? webkincstarPrimaryDatum
  })
  /** Scheduled §6m historical window selected (not single --datum; gate only). */
  const includeScheduledHistorical =
    !explicitWebkincstarDatums && !options.webkincstarDatum && offeringGateOpen
  const tipLookbackDatums = resolveWebkincstarLookbackDatums({
    primaryDatum: webkincstarPrimaryDatum,
    previousDays: previous.priceCalendar?.days,
    reports: webkincstarReports
  })
  const historicalDatums = includeScheduledHistorical
    ? resolveWebkincstarHistoricalBackfillDatums({
        previousDays: previous.priceCalendar?.days,
        reports: webkincstarReports
      })
    : []
  const webkincstarDatums = explicitWebkincstarDatums
    ? options.webkincstarDatums!
    : options.webkincstarDatum
      ? [options.webkincstarDatum]
      : mergeWebkincstarFetchDatums(tipLookbackDatums, historicalDatums)
  const webkincstarHistoricalEnabled =
    explicitWebkincstarDatums || includeScheduledHistorical
  /** Tip lookback never invents (ADR 0048); only hist window / explicit CLI datums. */
  const inventDatums = new Set(
    explicitWebkincstarDatums ? webkincstarDatums : historicalDatums
  )
  const shouldFetchWebkincstar =
    !options.skipWebkincstar &&
    (Boolean(options.webkincstarTextByReport) || !offlineAkk)

  if (shouldFetchWebkincstar) {
    const calendarDaysAccum: PriceCalendarDay[] = []
    // Offline textByReport fixtures only cover one datum — fetch that primary once
    // unless an explicit multi-day / --datum list was provided.
    const datumsToFetch =
      options.webkincstarTextByReport &&
      !options.webkincstarDatum &&
      !(Array.isArray(options.webkincstarDatums) && options.webkincstarDatums.length > 0)
        ? [webkincstarPrimaryDatum]
        : webkincstarDatums

    for (const webkincstarDatum of datumsToFetch) {
      try {
        const fetched = await fetchWebkincstarSnapshots({
          datum: webkincstarDatum,
          rawDir: path.join(options.rawDir, 'webkincstar', webkincstarDatum),
          fetchImpl: options.fetchImpl,
          textByReport: options.webkincstarTextByReport,
          reports: webkincstarReports
        })

        if (fetched.failures.length > 0) {
          webkincstarSoftFailed = true
          for (const failure of fetched.failures) {
            logWebkincstarSoftFail(
              failure.error instanceof Error
                ? failure.error
                : new Error(String(failure.error))
            )
            console.error(
              `[market-data] WebKincstár report soft-fail: ${failure.reportName} datum=${webkincstarDatum}`
            )
          }
        }

        if (fetched.reports.length === 0) {
          const appendable = fetchFailedCalendarDaysAppendable(
            webkincstarDatum,
            webkincstarReports,
            previous.priceCalendar
          )
          webkincstarFetchFailedDays += appendable.length
          calendarDaysAccum.push(...appendable)
        } else {
          // Overlay + seal decision are per successful report: matched quotes still
          // apply; durable priced/no_price seals are omitted only for reports that
          // contributed unmatched soft-skips (siblings for the same datum may seal).
          const sealableCalendarDays: PriceCalendarDay[] = []
          for (const fetchedReport of fetched.reports) {
            const normalizedOne = normalizeWebkincstarReports([fetchedReport.parsed])
            if (normalizedOne.unmatchedNames.length > 0) {
              console.error(
                `[market-data] WebKincstár unmatched instrument names (soft-skip): ${normalizedOne.unmatchedNames.join(', ')}`
              )
            }
            const inventUnmatched = inventDatums.has(webkincstarDatum)
            const extraSeries = previousSeriesForJoin(previous)
            const akkResolvedByLabel = new Map<
              string,
              { family: FamilyCode; series: SeriesRecord }
            >()
            /** Soft-fail / budget-exhausted — soft-skip; do not invent this run. */
            const refuseInventKeys = new Set<string>()
            if (inventUnmatched) {
              const unmatched = listUnmatchedWebkincstarInstruments(
                mergeSnapshotInput,
                normalizedOne.snapshot,
                extraSeries
              )
              for (const u of unmatched) {
                let deferred = false
                let hit = await resolveAkkSecurityByLabel(u.name, {
                  index: akkResolveIndex,
                  budget: akkResolveBudget,
                  preferredFamily: u.family,
                  asOf: mergeSnapshotInput.asOf ?? normalizedOne.snapshot.asOf,
                  fetchImpl: options.fetchImpl
                })
                if (!hit.series && isAkkResolveDeferred(hit.via)) deferred = true
                if (!hit.series && u.id !== u.name) {
                  const byId = await resolveAkkSecurityByLabel(u.id, {
                    index: akkResolveIndex,
                    budget: akkResolveBudget,
                    preferredFamily: u.family,
                    asOf: mergeSnapshotInput.asOf ?? normalizedOne.snapshot.asOf,
                    fetchImpl: options.fetchImpl
                  })
                  if (byId.series) {
                    hit = byId
                    deferred = false
                  } else if (isAkkResolveDeferred(byId.via)) {
                    deferred = true
                  }
                }
                if (hit.series) {
                  const resolvedFamily = u.family
                  const entry = { family: resolvedFamily, series: hit.series }
                  // Family-scoped keys only (ADR 0048).
                  akkResolvedByLabel.set(`${u.family}\0${u.id}`, entry)
                  akkResolvedByLabel.set(`${u.family}\0${u.name}`, entry)
                  const key = `${resolvedFamily}\0${hit.series.id}`
                  if (!akkResolvedSeriesByKey.has(key)) {
                    akkResolvedSeriesByKey.set(key, {
                      family: resolvedFamily,
                      id: hit.series.id
                    })
                  }
                } else if (deferred) {
                  refuseInventKeys.add(`${u.family}\0${u.id}`)
                }
              }
            }
            const overlay = applyWebkincstarQuotes(mergeSnapshotInput, normalizedOne.snapshot, {
              extraSeries,
              inventUnmatched,
              akkResolvedByLabel:
                akkResolvedByLabel.size > 0 ? akkResolvedByLabel : undefined,
              refuseInventKeys: refuseInventKeys.size > 0 ? refuseInventKeys : undefined
            })
            if (overlay.akkResolvedSeries.length > 0) {
              for (const series of overlay.akkResolvedSeries) {
                const key = `${series.family}\0${series.id}`
                if (!akkResolvedSeriesByKey.has(key)) {
                  akkResolvedSeriesByKey.set(key, { family: series.family, id: series.id })
                }
              }
              console.error(
                `[market-data] WebKincstár ÁKK-resolved ${overlay.akkResolvedSeries.length} series (ADR 0048; ${fetchedReport.reportName}): ${overlay.akkResolvedSeries
                  .map((s) => `${s.family}/${s.id}←${s.wkLabel}`)
                  .join('; ')}`
              )
            }
            if (overlay.inventedSeries.length > 0) {
              for (const series of overlay.inventedSeries) {
                const key = `${series.family}\0${series.id}`
                if (!webkincstarSeriesInventedByKey.has(key)) {
                  webkincstarSeriesInventedByKey.set(key, series)
                }
              }
              console.error(
                `[market-data] WebKincstár invented ${overlay.inventedSeries.length} series stub(s) (ADR 0048; ${fetchedReport.reportName}): ${overlay.inventedSeries
                  .map((s) => `${s.family}/${s.id}`)
                  .join('; ')}`
              )
            }
            if (overlay.skippedUnmatched > 0) {
              webkincstarOverlaySkipped += overlay.skippedUnmatched
              for (const series of overlay.skippedUnmatchedSeries) {
                const key = `${series.family}\0${series.id}`
                if (!webkincstarOverlaySkippedSeriesByKey.has(key)) {
                  webkincstarOverlaySkippedSeriesByKey.set(key, series)
                }
              }
              const sample = overlay.skippedUnmatchedQuotes
                .map((q) => `${q.family}/${q.id} (${q.name} @ ${q.settleDate})`)
                .join('; ')
              const more =
                overlay.skippedUnmatched > overlay.skippedUnmatchedQuotes.length
                  ? `; …+${overlay.skippedUnmatched - overlay.skippedUnmatchedQuotes.length} more`
                  : ''
              console.error(
                `[market-data] WebKincstár overlay skipped ${overlay.skippedUnmatched} quote(s) with no catalog series match (${fetchedReport.reportName}): ${sample}${more}`
              )
            }
            mergeSnapshotInput = overlay.snapshot
            if (overlay.hasQuotes) webkincstarHasQuotes = true
            if (overlay.skippedUnmatched === 0) {
              sealableCalendarDays.push(...normalizedOne.calendarDays)
            }
          }

          const failedReportNames = fetched.failures.map((f) => f.reportName)
          const failedDays = fetchFailedCalendarDaysAppendable(
            webkincstarDatum,
            failedReportNames,
            previous.priceCalendar
          )
          webkincstarFetchFailedDays += failedDays.length
          calendarDaysAccum.push(...sealableCalendarDays, ...failedDays)
        }
      } catch (err) {
        logWebkincstarSoftFail(err)
        webkincstarSoftFailed = true
        const appendable = fetchFailedCalendarDaysAppendable(
          webkincstarDatum,
          webkincstarReports,
          previous.priceCalendar
        )
        webkincstarFetchFailedDays += appendable.length
        calendarDaysAccum.push(...appendable)
      }
    }

    if (calendarDaysAccum.length > 0) {
      priceCalendarUpdate = priceCalendarFileFromDays(calendarDaysAccum, generatedAt)
    }
  }

  let offeringsUpdated = false
  let offeringsSoftFailed = false
  let offeringPdfsDownloaded = 0
  let offeringPdfsPending = 0
  let offeringPdfsParseFailed = 0
  let offeringPdfsSkippedNoSchedule = 0
  let offeringPdfsRefreshQueued = 0
  let offeringPdfsRefreshDownloaded = 0
  const offeringPdfsTranscribedSeries: OfferingPdfSeriesRef[] = []
  const offeringPdfsParseFailedSeries: OfferingPdfSeriesRef[] = []
  const offeringPdfsSkippedSeries: OfferingPdfSeriesRef[] = []
  const offeringTip = emptyOfferingSourceProgress()
  const offeringBackfill = emptyOfferingSourceProgress()
  const offeringUnattributed = emptyOfferingSourceProgress()
  let offeringsByFamily: Partial<Record<FamilyCode, Record<string, OfferingFile>>> | undefined
  let offeringArchiveUpdate: OfferingArchiveFile | null | undefined
  let offeringListingDiscovery: Partial<
    Record<OfferingFamilyCode, OfferingListingDiscoveryState>
  > | null = previous.offeringArchive?.listingDiscovery ?? null
  let seriesSaleWindows:
    | Array<{ family: FamilyCode; seriesId: string; saleWindow: SaleWindow }>
    | undefined
  let seriesIdentityEnrichments: SeriesIdentityEnrichment[] | undefined
  /** MÁK FIX paymentRates → coupons/<id>.json (never FLOAT inventions). */
  let couponUpsertsByFamily: Partial<Record<FamilyCode, Record<string, CouponsFile>>> | undefined

  const reparseParseFailed =
    options.reparseParseFailed === true ||
    process.env.MARKET_REPARSE_PARSE_FAILED === '1' ||
    process.env.MARKET_REPARSE_PARSE_FAILED === 'true'
  const invalidateWordingCalendars =
    options.invalidateWordingCalendars === true ||
    process.env.MARKET_INVALIDATE_WORDING_CALENDARS === '1' ||
    process.env.MARKET_INVALIDATE_WORDING_CALENDARS === 'true'

  const shouldFetchOfferings =
    !options.skipOfferings &&
    (Boolean(options.offeringEnvelopesByFamily) || !offlineAkk)

  if (shouldFetchOfferings) {
    try {
      const offeringFamilies = options.offeringEnvelopesByFamily
        ? (Object.keys(options.offeringEnvelopesByFamily) as OfferingFamilyCode[])
        : undefined
      const fetched = await fetchAkkOfferingListings({
        rawDir: path.join(options.rawDir, 'offerings'),
        fetchImpl: options.fetchImpl,
        envelopesByFamily: options.offeringEnvelopesByFamily,
        backfillEnvelopesByFamily: options.offeringBackfillEnvelopesByFamily,
        offeringArchive: previous.offeringArchive,
        // Offline fixtures are partial — do not soft-fail-retry missing labels via fetchImpl.
        families: offeringFamilies
      })

      offeringTip.familiesSoftFailed = fetched.failures.length
      if (fetched.failures.length > 0) {
        offeringsSoftFailed = true
        for (const failure of fetched.failures) {
          logOfferingsSoftFail(
            failure.error instanceof Error
              ? failure.error
              : new Error(String(failure.error))
          )
          console.error(`[market-data] offerings family soft-fail: ${failure.family}`)
        }
      }

      if (fetched.byFamily.length === 0) {
        if (fetched.failures.length > 0) {
          offeringsSoftFailed = true
        }
      } else {
        offeringTip.familiesOk = fetched.byFamily.length
        const listingDiscoveryUpdates: Partial<
          Record<OfferingFamilyCode, OfferingListingDiscoveryState>
        > = {}
        for (const fam of fetched.byFamily) {
          if (fam.listingDiscoveryNext) {
            listingDiscoveryUpdates[fam.family] = fam.listingDiscoveryNext
          }
          // Count exhausted from the post-run cursor (includes mid-run advances
          // that mark exhausted while backfillStatus stays 'merged').
          if (fam.listingDiscoveryNext?.exhausted) {
            offeringBackfill.familiesExhausted += 1
          }
          if (fam.backfillStatus === 'merged') offeringBackfill.familiesOk += 1
          else if (fam.backfillStatus === 'soft_failed') {
            offeringBackfill.familiesSoftFailed += 1
          } else if (fam.backfillStatus === 'exhausted') {
            // Already counted via listingDiscoveryNext.exhausted above.
          } else if (fam.backfillStatus === 'no_cursor') {
            offeringBackfill.familiesNoCursor += 1
          } else {
            offeringBackfill.familiesSkipped += 1
          }
        }

        const listingSourceByUuid = new Map<string, OfferingListingSource>()
        for (const fam of fetched.byFamily) {
          for (const [uuid, source] of offeringListingSourceByUuid(
            fam.tipEnvelope,
            fam.backfillEnvelope
          )) {
            // Tip wins if already present from another family's page (should not overlap).
            if (!listingSourceByUuid.has(uuid) || source === 'tip') {
              listingSourceByUuid.set(uuid, source)
            }
          }
        }

        const sourceProgress = (source: OfferingListingSource): OfferingSourceProgress => {
          if (source === 'tip') return offeringTip
          if (source === 'backfill') return offeringBackfill
          return offeringUnattributed
        }

        const bumpRow = (row: NormalizedOfferingListingRow): void => {
          const source = resolveOfferingListingSource(row.pathUuid, listingSourceByUuid)
          const bucket = bucketOfferingResourceType(row.resourceType)
          sourceProgress(source).rows[bucket] += 1
        }

        const listingRows = fetched.byFamily.flatMap((f) =>
          normalizeOfferingEnvelope(f.envelope, f.family)
        )
        for (const row of listingRows) bumpRow(row)

        const diff = diffOfferingsAgainstArchive(
          listingRows,
          previous.offeringArchive?.documents,
          { reparseParseFailed }
        )

        const knownByUuid = new Map(
          (previous.offeringArchive?.documents ?? []).map((d) => [
            d.pathUuid.toLowerCase(),
            d
          ])
        )
        const transcribedSeriesIds = new Set(
          (previous.offeringArchive?.documents ?? [])
            .filter((d) => d.status === 'transcribed')
            .map((d) => `${d.family}\0${d.seriesId}`)
        )

        // ISSUE known (hashed) vs queued, split by tip/backfill listing source.
        const queuedUuids = new Set(
          diff.unknownDocuments
            .map((r) => r.pathUuid?.toLowerCase())
            .filter((u): u is string => Boolean(u))
        )
        for (const row of listingRows) {
          if (!row.pathUuid || !isOfferingPdfEligible(row)) continue
          const uuid = row.pathUuid.toLowerCase()
          const source = resolveOfferingListingSource(uuid, listingSourceByUuid)
          if (queuedUuids.has(uuid)) {
            sourceProgress(source).pdfQueue += 1
          } else {
            const known = knownByUuid.get(uuid)
            if (known?.sha256) sourceProgress(source).issueKnownHashed += 1
          }
        }

        const outcomeRef = (row: NormalizedOfferingListingRow): OfferingPdfSeriesRef => ({
          family: row.family,
          seriesId: row.seriesId,
          resourceType: row.resourceType,
          listingSource: resolveOfferingListingSource(row.pathUuid, listingSourceByUuid)
        })

        // Always index listing rows as listed first; PDF gate upgrades unknowns.
        const archiveUpserts = listingRows
          .map((row) => archiveDocumentFromListing(row, 'listed'))
          .filter((d): d is NonNullable<typeof d> => d != null)

        const offeringUpdates: OfferingFile[] = []
        const couponUpserts: Partial<Record<FamilyCode, Record<string, CouponsFile>>> = {}

        // Prospective FIX coupon seeds for this run — treat as defined rates when
        // deciding leftover refresh so rate-only ktv FIX does not burn a PDF slot
        // that same-run seed would cover (calendar-missing still refreshes).
        const tipKtvForSeed = previous.families.ktv
        const seriesForProspectiveSeed = [
          ...tipKtvForSeed.series.series,
          ...(combined.snapshot.byFamily.ktv?.series ?? [])
        ]
        const prospectiveSeedSeen = new Set<string>()
        const prospectiveSeedSeries = seriesForProspectiveSeed.filter((s) => {
          if (prospectiveSeedSeen.has(s.id)) return false
          prospectiveSeedSeen.add(s.id)
          return true
        })
        const prospectiveKtvSeeds = collectKtvFixCouponSeeds({
          catalog,
          allampapirPricesByPaper,
          series: prospectiveSeedSeries,
          existingCoupons: tipKtvForSeed.coupons,
          offeringCouponUpserts: {}
        })

        // Incomplete transcribed refresh: fill leftover slots under the same
        // ≤20/family/day cap (unknowns rank first).
        const refresh = collectOfferingPdfRefreshCandidates({
          documents: previous.offeringArchive?.documents,
          offeringsByFamily: Object.fromEntries(
            FAMILIES.map((family) => [family, previous.families[family].offerings ?? {}])
          ),
          couponsByFamily: Object.fromEntries(
            FAMILIES.map((family) => {
              const base = previous.families[family].coupons ?? {}
              if (family === 'ktv' && Object.keys(prospectiveKtvSeeds).length > 0) {
                return [family, { ...base, ...prospectiveKtvSeeds }]
              }
              return [family, base]
            })
          ),
          seriesByFamily: Object.fromEntries(
            FAMILIES.map((family) => [family, previous.families[family].series.series])
          ),
          cashflowsByFamily: Object.fromEntries(
            FAMILIES.map((family) => [family, previous.families[family].cashflows ?? {}])
          ),
          alreadyQueuedUuids: queuedUuids
        })
        offeringPdfsRefreshQueued = refresh.rows.length
        const pdfQueueRows = [...diff.unknownDocuments, ...refresh.rows]

        // Offline fixture runs without a live fetchImpl for PDFs: only download when
        // not purely offline, or when a custom fetchImpl is supplied for tests.
        const shouldDownloadPdfs = !offlineAkk || Boolean(options.fetchImpl)
        if (shouldDownloadPdfs && pdfQueueRows.length > 0) {
          const pdfResult = await fetchOfferingPdfsForListings(pdfQueueRows, knownByUuid, {
            rawDir: path.join(options.rawDir, 'offerings', 'pdf'),
            fetchImpl: options.fetchImpl,
            reparseParseFailed,
            refreshUuids: refresh.refreshUuids,
            transcribedSeriesIds
          })
          offeringPdfsDownloaded = pdfResult.downloadedCount
          offeringPdfsPending = pdfResult.pendingCount
          offeringPdfsRefreshDownloaded = pdfResult.downloaded.filter((d) =>
            refresh.refreshUuids.has((d.row.pathUuid ?? '').toLowerCase())
          ).length

          const unknownByUuid = new Map(
            pdfQueueRows
              .filter((r) => r.pathUuid)
              .map((r) => [r.pathUuid!.toLowerCase(), r])
          )

          for (const dl of pdfResult.downloaded) {
            const ref = outcomeRef(dl.row)
            const prog = sourceProgress(ref.listingSource)
            prog.pdfsDownloaded += 1
            try {
              const uuidKey = (dl.row.pathUuid ?? '').toLowerCase()
              const injected = options.offeringPdfTextByUuid?.[uuidKey]
              const text =
                injected != null && injected !== ''
                  ? injected
                  : await pdfBytesToTextLayout(dl.bytes)
              if (classifyOfferingPdfText(text) === 'skip_no_schedule') {
                offeringPdfsSkippedNoSchedule += 1
                prog.pdfsSkippedNoSchedule += 1
                offeringPdfsSkippedSeries.push(ref)
                prog.skipped.push(ref)
                console.error(
                  `[market-data] offering PDF skipped (no schedule) for ${dl.row.pathUuid}`
                )
                const skipped = archiveDocumentFromListing(dl.row, 'skipped_no_schedule', {
                  sha256: dl.sha256,
                  bytes: dl.bytes.byteLength,
                  sourceHost: dl.sourceHost
                })
                if (skipped) archiveUpserts.push(skipped)
                continue
              }
              const parsed = parseOfferingPdfText(text)
              const issueDate =
                extractIssueDate(text) ||
                previous.families[dl.row.family]?.series.series.find(
                  (s) => s.id === dl.row.seriesId
                )?.issue ||
                null
              const stub = offeringStubFromListing(dl.row, {
                paymentDates: parsed.paymentDates,
                paymentRates: parsed.paymentRates,
                paymentDatesSource: parsed.paymentDatesSource,
                dayCount: parsed.dayCount,
                maturity: parsed.maturity,
                issue: issueDate
              })
              offeringUpdates.push(stub)
              // ADR 0044: FIX paymentRates → coupons/<id>.json; FLOAT all-null → skip.
              // ADR 0049: skip when tip already has official getCashflow rates.
              // ADR 0053: MÁPP Éves kamat → mapp/coupons closed period bands.
              const tipCashflow =
                previous.families[dl.row.family]?.cashflows?.[dl.row.seriesId]
              if (
                dl.row.family === 'ktv' &&
                Array.isArray(parsed.paymentRates) &&
                parsed.paymentDates.length > 0 &&
                !cashflowHasDefinedInterestRates(tipCashflow)
              ) {
                const coupons = couponsFileFromMakPaymentTable({
                  family: 'ktv',
                  seriesId: dl.row.seriesId,
                  issueDate,
                  paymentDates: parsed.paymentDates,
                  paymentRates: parsed.paymentRates
                })
                if (coupons) {
                  if (!couponUpserts.ktv) couponUpserts.ktv = {}
                  couponUpserts.ktv[dl.row.seriesId] = coupons
                }
              }
              if (
                dl.row.family === 'mapp' &&
                Array.isArray(parsed.paymentRates) &&
                parsed.paymentDates.length > 0 &&
                !cashflowHasDefinedInterestRates(tipCashflow)
              ) {
                const coupons = couponsFileFromMappPaymentTable({
                  family: 'mapp',
                  seriesId: dl.row.seriesId,
                  issueDate,
                  paymentDates: parsed.paymentDates,
                  paymentRates: parsed.paymentRates,
                  paymentPeriodStarts: parsed.paymentPeriodStarts
                })
                if (coupons) {
                  if (!couponUpserts.mapp) couponUpserts.mapp = {}
                  couponUpserts.mapp[dl.row.seriesId] = coupons
                }
              }
              const transcribed = archiveDocumentFromListing(dl.row, 'transcribed', {
                sha256: dl.sha256,
                bytes: dl.bytes.byteLength,
                sourceHost: dl.sourceHost
              })
              if (transcribed) archiveUpserts.push(transcribed)
              offeringPdfsTranscribedSeries.push(ref)
              prog.transcribed.push(ref)
            } catch (err) {
              offeringPdfsParseFailed += 1
              prog.pdfsParseFailed += 1
              offeringPdfsParseFailedSeries.push(ref)
              prog.parseFailed.push(ref)
              console.error(
                `[market-data] offering PDF parse failed for ${dl.row.pathUuid}: ${
                  err instanceof Error ? err.message : String(err)
                }`
              )
              const failed = archiveDocumentFromListing(dl.row, 'parse_failed', {
                sha256: dl.sha256,
                bytes: dl.bytes.byteLength,
                sourceHost: dl.sourceHost
              })
              if (failed) archiveUpserts.push(failed)
            }
          }

          // Keep pending / download_failed upserts that were not transcribed.
          for (const doc of pdfResult.archiveUpserts) {
            if (doc.status === 'downloaded') continue
            archiveUpserts.push(doc)
            const row =
              unknownByUuid.get(doc.pathUuid.toLowerCase()) ??
              ({
                family: doc.family,
                seriesId: doc.seriesId,
                resourceType: doc.resourceType,
                pathUuid: doc.pathUuid
              } as NormalizedOfferingListingRow)
            const ref = outcomeRef(row)
            const prog = sourceProgress(ref.listingSource)
            if (doc.status === 'pending_download') {
              prog.pdfsPending += 1
              prog.pending.push(ref)
            } else if (doc.status === 'download_failed') {
              prog.pdfsDownloadFailed += 1
              prog.downloadFailed.push(ref)
            }
          }
        } else if (diff.unknownDocuments.length > 0) {
          // Offline listing fixtures: leave unknowns as listed (no network PDFs).
          offeringPdfsPending = 0
        }

        const previousOfferings: Partial<Record<FamilyCode, Record<string, OfferingFile>>> =
          Object.fromEntries(
            FAMILIES.map((family) => [family, previous.families[family].offerings ?? {}])
          )
        const mergedOfferings = mergeOfferingsState(
          previousOfferings,
          previous.offeringArchive,
          {
            listingRows,
            saleWindowsBySeries: diff.saleWindowsBySeries,
            archiveUpserts,
            offeringUpdates,
            listingDiscoveryUpdates,
            generatedAt
          }
        )
        offeringsByFamily = mergedOfferings.offeringsByFamily
        offeringArchiveUpdate = mergedOfferings.offeringArchive
        seriesSaleWindows = mergedOfferings.seriesSaleWindows
        seriesIdentityEnrichments = mergedOfferings.seriesIdentityEnrichments
        offeringListingDiscovery =
          mergedOfferings.offeringArchive.listingDiscovery ??
          (Object.keys(listingDiscoveryUpdates).length > 0 ? listingDiscoveryUpdates : null)
        if (Object.keys(couponUpserts).length > 0) {
          couponUpsertsByFamily = couponUpserts
        }
        offeringsUpdated =
          mergedOfferings.offeringsChanged ||
          mergedOfferings.archiveChanged ||
          mergedOfferings.saleWindowsChanged ||
          (seriesIdentityEnrichments?.length ?? 0) > 0 ||
          Boolean(couponUpsertsByFamily)
      }
    } catch (err) {
      logOfferingsSoftFail(err)
      offeringsSoftFailed = true
    }
  }

  // Coupon completeness: seed ktv FIX coupons from ÁKK/allampapir annual coupon
  // when tip has no defined rates. Offering paymentRates upserts win on conflict.
  {
    const tipKtv = previous.families.ktv
    const seriesForSeed = [
      ...tipKtv.series.series,
      ...(combined.snapshot.byFamily.ktv?.series ?? [])
    ]
    const seen = new Set<string>()
    const deduped = seriesForSeed.filter((s) => {
      if (seen.has(s.id)) return false
      seen.add(s.id)
      return true
    })
    // Treat tip cashflow-defined rates as already-present (ADR 0049 precedence).
    const existingForSeed = { ...tipKtv.coupons }
    for (const [id, cf] of Object.entries(tipKtv.cashflows ?? {})) {
      const fromCf = couponsFileFromAkkCashflow(cf)
      if (fromCf) existingForSeed[id] = fromCf
    }
    const seeds = collectKtvFixCouponSeeds({
      catalog,
      allampapirPricesByPaper,
      series: deduped,
      existingCoupons: existingForSeed,
      offeringCouponUpserts: couponUpsertsByFamily?.ktv
    })
    if (Object.keys(seeds).length > 0) {
      const ktvUpserts = {
        ...seeds,
        ...(couponUpsertsByFamily?.ktv ?? {})
      }
      couponUpsertsByFamily = {
        ...(couponUpsertsByFamily ?? {}),
        ktv: ktvUpserts
      }
    }
  }

  // ADR 0049: ÁKK getCashflow queue (≤20/run) for tip catalog series.
  const CASHFLOW_FAMILIES: FamilyCode[] = ['dkj', 'pmap', 'bmap', 'ktv']
  let cashflowArchiveUpdate: CashflowArchiveFile | null | undefined
  let cashflowUpsertsByFamily:
    | Partial<Record<FamilyCode, Record<string, CashflowFile>>>
    | undefined
  let cashflowsEnqueued = 0
  let cashflowsFetched = 0
  let cashflowsFailed = 0
  let cashflowsBacklog = cashflowArchiveBacklogCount(previous.cashflowArchive)
  let wordingCalendarsCleared = 0
  let cashflowCalendarsRestored = 0
  let tipCashflowsByFamily: Partial<Record<FamilyCode, Record<string, CashflowFile>>> =
    {}

  if (!options.skipCashflows) {
    // ADR 0049: previous tip + this-run snapshot, ÁKK-identity only (skip WK stubs).
    const tipSeriesByFamily: Partial<
      Record<FamilyCode, Array<{ id: string; identitySource?: string }>>
    > = {}
    for (const family of CASHFLOW_FAMILIES) {
      tipSeriesByFamily[family] = [
        ...previous.families[family].series.series,
        ...(mergeSnapshotInput.byFamily[family]?.series ?? [])
      ]
    }
    const tipRefs = collectAkkCashflowTipSeriesRefs(tipSeriesByFamily)
    const synced = syncCashflowArchiveFromTipSeries({
      archive: previous.cashflowArchive,
      tipSeries: tipRefs,
      generatedAt
    })
    cashflowsEnqueued = synced.enqueued
    let archive = synced.archive
    const selected = selectCashflowFetches(archive.documents, MAX_CASHFLOW_FETCHES_PER_RUN)
    const upserts: Partial<Record<FamilyCode, Record<string, CashflowFile>>> = {}

    for (const doc of selected) {
      try {
        let envelope = options.cashflowEnvelopesBySeriesId?.[doc.seriesId]
        if (!envelope) {
          if (offlineAkk) {
            // Offline fixture runs: only drain series with explicit envelopes;
            // leave others pending for a later live run.
            continue
          }
          const fetched = await fetchAkkCashflow({
            longName: doc.seriesId,
            rawDir: path.join(options.rawDir, 'cashflows'),
            fetchImpl: options.fetchImpl
          })
          envelope = fetched.envelope
        }
        const file = cashflowFileFromEnvelope({
          seriesId: doc.seriesId,
          family: doc.family,
          envelope
        })
        if (!upserts[doc.family]) upserts[doc.family] = {}
        upserts[doc.family]![doc.seriesId] = file
        archive = markCashflowFetched({
          archive,
          seriesId: doc.seriesId,
          family: doc.family,
          cashflow: file,
          fetchedAt: generatedAt
        })
        cashflowsFetched += 1
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        console.warn(
          `[market-data] getCashflow soft-fail for ${doc.seriesId}: ${message}`
        )
        archive = markCashflowFetchFailed({
          archive,
          seriesId: doc.seriesId,
          family: doc.family,
          error: message,
          failedAt: generatedAt
        })
        cashflowsFailed += 1
      }
    }

    archive = { ...archive, generatedAt }
    cashflowArchiveUpdate = archive
    cashflowsBacklog = cashflowArchiveBacklogCount(archive)
    if (Object.keys(upserts).length > 0) {
      cashflowUpsertsByFamily = upserts
    }

    // Derive official coupon bands from tip cashflows (previous + this run).
    for (const family of CASHFLOW_FAMILIES) {
      tipCashflowsByFamily[family] = {
        ...(previous.families[family].cashflows ?? {}),
        ...(upserts[family] ?? {})
      }
    }
    const fromCashflow = collectCashflowCouponUpserts({ tipCashflowsByFamily })
    couponUpsertsByFamily = mergeCouponUpsertsPreferring(
      couponUpsertsByFamily,
      fromCashflow
    )
  } else {
    for (const family of CASHFLOW_FAMILIES) {
      tipCashflowsByFamily[family] = {
        ...(previous.families[family].cashflows ?? {})
      }
    }
  }

  // ADR 0050: scrub unknown-source calendars; persist getCashflow paymentDates.
  {
    let calendarOfferings: Partial<Record<FamilyCode, Record<string, OfferingFile>>> =
      offeringsByFamily
        ? structuredClone(offeringsByFamily)
        : {}
    for (const family of OFFERING_FAMILIES) {
      if (!calendarOfferings[family]) {
        calendarOfferings[family] = structuredClone(
          previous.families[family]?.offerings ?? {}
        )
      }
    }

    if (invalidateWordingCalendars) {
      const scrubbed = clearUnknownSourceOfferingCalendars({
        offeringsByFamily: calendarOfferings
      })
      calendarOfferings = scrubbed.offeringsByFamily
      wordingCalendarsCleared = scrubbed.cleared
    }

    const applied = applyCashflowCalendarsToOfferings({
      offeringsByFamily: calendarOfferings,
      cashflowsByFamily: tipCashflowsByFamily
    })
    calendarOfferings = applied.offeringsByFamily
    cashflowCalendarsRestored = applied.restored

    if (wordingCalendarsCleared > 0 || cashflowCalendarsRestored > 0) {
      offeringsByFamily = calendarOfferings
      offeringsUpdated = true
    }
  }

  // Dual-source or WebKincstár overlay may rewrite same settleDate vs prior tip.
  const mergeOptions: Parameters<typeof mergeSnapshot>[2] = {
    generatedAt,
    allowSameDayRewrite: combined.dualSource || webkincstarHasQuotes
  }
  if (retailInterestUpdate !== undefined) {
    mergeOptions.retailInterest = retailInterestUpdate
  }
  if (inflationUpdate !== undefined) {
    mergeOptions.inflation = inflationUpdate
  }
  if (buborUpdate !== undefined) {
    mergeOptions.bubor = buborUpdate
  }
  if (settlementCalendarUpdate !== undefined) {
    mergeOptions.settlementCalendar = settlementCalendarUpdate
  }
  if (priceCalendarUpdate !== undefined) {
    mergeOptions.priceCalendar = priceCalendarUpdate
  }
  if (offeringsByFamily !== undefined) {
    mergeOptions.offeringsByFamily = offeringsByFamily
  }
  if (offeringArchiveUpdate !== undefined) {
    mergeOptions.offeringArchive = offeringArchiveUpdate
  }
  if (seriesSaleWindows !== undefined) {
    mergeOptions.seriesSaleWindows = seriesSaleWindows
  }
  if (seriesIdentityEnrichments !== undefined && seriesIdentityEnrichments.length > 0) {
    mergeOptions.seriesIdentityEnrichments = seriesIdentityEnrichments
  }
  if (couponUpsertsByFamily !== undefined) {
    mergeOptions.couponUpsertsByFamily = couponUpsertsByFamily
  }
  if (cashflowUpsertsByFamily !== undefined) {
    mergeOptions.cashflowUpsertsByFamily = cashflowUpsertsByFamily
  }
  if (cashflowArchiveUpdate !== undefined) {
    mergeOptions.cashflowArchive = cashflowArchiveUpdate
  }
  const merged = mergeSnapshot(previous, mergeSnapshotInput, mergeOptions)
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
    retailInterestUpdated: retailInterestUpdate !== undefined,
    retailInterestSoftFailed,
    inflationUpdated: inflationUpdate !== undefined,
    buborUpdated: buborUpdate !== undefined,
    settlementCalendarUpdated: settlementCalendarUpdate !== undefined,
    webkincstarUpdated: priceCalendarUpdate !== undefined || webkincstarHasQuotes,
    webkincstarSoftFailed,
    offeringsUpdated,
    offeringsSoftFailed,
    offeringPdfsDownloaded,
    offeringPdfsPending,
    offeringPdfsParseFailed,
    offeringPdfsSkippedNoSchedule,
    offeringPdfsRefreshQueued,
    offeringPdfsRefreshDownloaded,
    webkincstarFetchFailedDays,
    webkincstarHistoricalEnabled: shouldFetchWebkincstar ? webkincstarHistoricalEnabled : false,
    webkincstarHistoricalGateOpen: offeringGateOpen,
    webkincstarDatumsFetched: shouldFetchWebkincstar ? [...webkincstarDatums] : [],
    webkincstarOverlaySkipped,
    webkincstarOverlaySkippedSeries: [...webkincstarOverlaySkippedSeriesByKey.values()].sort(
      (a, b) => a.family.localeCompare(b.family) || a.id.localeCompare(b.id)
    ),
    webkincstarSeriesInvented: webkincstarSeriesInventedByKey.size,
    webkincstarSeriesInventedSeries: [...webkincstarSeriesInventedByKey.values()].sort(
      (a, b) => a.family.localeCompare(b.family) || a.id.localeCompare(b.id)
    ),
    akkResolvedSeries: akkResolvedSeriesByKey.size,
    akkResolveExtraGets: akkResolveBudget.usedGets,
    wkOriginPromotedSameId,
    wkOriginRenamedMerged,
    wkOriginResolveMiss,
    wkOriginSoftFail,
    offeringBackfillFrontier,
    offeringBackfillFrontierHolders,
    offeringGateFrontier,
    offeringGateFrontierHolders,
    offeringListingDiscovery,
    offeringPdfsTranscribedSeries,
    offeringPdfsParseFailedSeries,
    offeringPdfsSkippedSeries,
    offeringTip,
    offeringBackfill,
    offeringUnattributed,
    cashflowsEnqueued,
    cashflowsFetched,
    cashflowsFailed,
    cashflowsBacklog,
    wordingCalendarsCleared,
    cashflowCalendarsRestored
  }
}

/** @deprecated Use ingestMarketData */
export const publishMarketData = ingestMarketData
export type PublishOptions = IngestOptions
export type PublishReport = IngestReport
