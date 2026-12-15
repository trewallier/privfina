/**
 * WebKincstár stage for market-data ingest: tip WK-origin promote, datum
 * selection, PDF fetch/overlay, and soft-fail calendar stubs.
 */
import {
  isAkkResolveDeferred,
  resolveAkkSecurityByLabel,
  type AkkCatalogResolveIndex,
  type AkkResolveBudget
} from './akk-security-resolve.ts'
import {
  applyWebkincstarQuotes,
  listUnmatchedWebkincstarInstruments
} from './combine-webkincstar.ts'
import {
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
import type { WebkincstarSkippedSeriesRef } from './ci-ingest-summary.ts'
import type { PriceCalendarDay } from './normalize-webkincstar.ts'
import type { MarketTreeState } from './merge.ts'
import { promoteWkOriginSeries } from './promote-wk-origin.ts'
import { priceCalendarFileFromDays } from './merge-price-calendar.ts'
import {
  fetchFailedCalendarDays,
  normalizeWebkincstarReports
} from './normalize-webkincstar.ts'
import {
  FAMILIES,
  type AkkEnvelope,
  type FamilyCode,
  type NormalizedSnapshot,
  type PriceCalendarFile,
  type SeriesRecord
} from './types.ts'
import { WEBKINCSTAR_REPORTS, type WebkincstarReportName } from './webkincstar-reports.ts'
import path from 'node:path'

export function logWebkincstarSoftFail(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err)
  console.error(
    `[market-data] WebKincstár soft-fail; recording fetch_failed calendar when possible and continuing dual-source publish: ${message}`
  )
}

/**
 * Soft-fail calendar stubs must not conflict with an existing (report, datum) row
 * (priced / no_price / prior fetch_failed). Append only keys that are still absent
 * so a later PDF outage cannot MergeError the whole ingest (ADR 0039 "when possible").
 */
export function fetchFailedCalendarDaysAppendable(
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

export function previousSeriesForJoin(
  previous: MarketTreeState
): Array<{ family: FamilyCode; series: SeriesRecord }> {
  const out: Array<{ family: FamilyCode; series: SeriesRecord }> = []
  for (const family of FAMILIES) {
    for (const series of previous.families[family].series.series) {
      out.push({ family, series })
    }
  }
  return out
}

export interface WkOriginPromoteInput {
  previousLoaded: MarketTreeState
  catalog: AkkEnvelope
  combinedAsOf: string | null
  akkResolveIndex: AkkCatalogResolveIndex
  akkResolveBudget: AkkResolveBudget
  promoteWkOrigin?: boolean
  fetchImpl?: typeof fetch
}

export interface WkOriginPromoteResult {
  previous: MarketTreeState
  wkOriginPromotedSameId: number
  wkOriginRenamedMerged: number
  wkOriginResolveMiss: number
  wkOriginSoftFail: number
}

/** Tip cutover before WK overlay / merge so joins see ÁKK-canonical ids (ADR 0048). */
export async function promoteWkOriginTip(
  input: WkOriginPromoteInput
): Promise<WkOriginPromoteResult> {
  const forcePromote =
    input.promoteWkOrigin === true || process.env.MARKET_PROMOTE_WK_ORIGIN === '1'
  let wkOriginPromotedSameId = 0
  let wkOriginRenamedMerged = 0
  let wkOriginResolveMiss = 0
  let wkOriginSoftFail = 0
  let previous = input.previousLoaded
  const hasWkOrigin = FAMILIES.some((family) =>
    input.previousLoaded.families[family].series.series.some(
      (s) => s.identitySource === 'webkincstar.allamkincstar.gov.hu'
    )
  )
  if (hasWkOrigin || forcePromote) {
    const tipClone = structuredClone(input.previousLoaded)
    const promote = await promoteWkOriginSeries(tipClone, {
      resolve: (label, preferredFamily) =>
        resolveAkkSecurityByLabel(label, {
          index: input.akkResolveIndex,
          budget: input.akkResolveBudget,
          preferredFamily,
          asOf: input.combinedAsOf ?? tipClone.manifest?.asOf ?? null,
          fetchImpl: input.fetchImpl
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
  return {
    previous,
    wkOriginPromotedSameId,
    wkOriginRenamedMerged,
    wkOriginResolveMiss,
    wkOriginSoftFail
  }
}

export interface WebkincstarStageInput {
  rawDir: string
  generatedAt: string
  offlineAkk: boolean
  previous: MarketTreeState
  combinedSnapshot: NormalizedSnapshot
  mergeSnapshotInput: NormalizedSnapshot
  akkResolveIndex: AkkCatalogResolveIndex
  akkResolveBudget: AkkResolveBudget
  akkResolvedSeriesByKey: Map<string, WebkincstarSkippedSeriesRef>
  webkincstarDatum?: string
  webkincstarDatums?: string[]
  webkincstarReports?: readonly WebkincstarReportName[]
  webkincstarTextByReport?: Partial<Record<WebkincstarReportName, string>>
  skipWebkincstar?: boolean
  fetchImpl?: typeof fetch
}

export interface WebkincstarStageResult {
  mergeSnapshotInput: NormalizedSnapshot
  priceCalendarUpdate: PriceCalendarFile | undefined
  webkincstarSoftFailed: boolean
  webkincstarHasQuotes: boolean
  webkincstarFetchFailedDays: number
  webkincstarOverlaySkipped: number
  webkincstarOverlaySkippedSeries: WebkincstarSkippedSeriesRef[]
  webkincstarSeriesInvented: number
  webkincstarSeriesInventedSeries: WebkincstarSkippedSeriesRef[]
  akkResolvedSeries: number
  webkincstarHistoricalEnabled: boolean
  webkincstarHistoricalGateOpen: boolean
  webkincstarDatumsFetched: string[]
  offeringBackfillFrontier: string | null
  offeringBackfillFrontierHolders: OfferingFrontierHolder[]
  offeringGateFrontier: string | null
  offeringGateFrontierHolders: OfferingFrontierHolder[]
  shouldFetchWebkincstar: boolean
}

export async function runWebkincstarStage(
  input: WebkincstarStageInput
): Promise<WebkincstarStageResult> {
  let priceCalendarUpdate: PriceCalendarFile | undefined
  let webkincstarSoftFailed = false
  let webkincstarHasQuotes = false
  let webkincstarFetchFailedDays = 0
  let webkincstarOverlaySkipped = 0
  const webkincstarOverlaySkippedSeriesByKey = new Map<string, WebkincstarSkippedSeriesRef>()
  const webkincstarSeriesInventedByKey = new Map<string, WebkincstarSkippedSeriesRef>()
  let mergeSnapshotInput = input.mergeSnapshotInput

  const webkincstarReports = input.webkincstarReports ?? WEBKINCSTAR_REPORTS
  const webkincstarPrimaryDatum = input.webkincstarDatum ?? budapestYesterdayIso()
  const frontierExtremes = offeringSuccessFrontierExtremes(input.previous.offeringArchive)
  const offeringBackfillFrontier = frontierExtremes.deepest?.published ?? null
  const offeringBackfillFrontierHolders = frontierExtremes.deepest?.holders ?? []
  const offeringGateFrontier = frontierExtremes.shallowest?.published ?? null
  const offeringGateFrontierHolders = frontierExtremes.shallowest?.holders ?? []
  // Explicit multi-day list (§6m CLI) wins; else single --datum; else tip path
  // (yesterday + ≤3 weekday lookback). Scheduled §6m historical window merges
  // only when every family’s shallowest contiguous success frontier is deep
  // enough; otherwise historical stays off. Operator bypass = explicit datums.
  const explicitWebkincstarDatums =
    Array.isArray(input.webkincstarDatums) && input.webkincstarDatums.length > 0
  const offeringGateOpen = shouldEnableWebkincstarHistoricalBackfill({
    archive: input.previous.offeringArchive,
    asOf: input.combinedSnapshot.asOf ?? webkincstarPrimaryDatum
  })
  /** Scheduled §6m historical window selected (not single --datum; gate only). */
  const includeScheduledHistorical =
    !explicitWebkincstarDatums && !input.webkincstarDatum && offeringGateOpen
  const tipLookbackDatums = resolveWebkincstarLookbackDatums({
    primaryDatum: webkincstarPrimaryDatum,
    previousDays: input.previous.priceCalendar?.days,
    reports: webkincstarReports
  })
  const historicalDatums = includeScheduledHistorical
    ? resolveWebkincstarHistoricalBackfillDatums({
        previousDays: input.previous.priceCalendar?.days,
        reports: webkincstarReports
      })
    : []
  const webkincstarDatums = explicitWebkincstarDatums
    ? input.webkincstarDatums!
    : input.webkincstarDatum
      ? [input.webkincstarDatum]
      : mergeWebkincstarFetchDatums(tipLookbackDatums, historicalDatums)
  const webkincstarHistoricalEnabled =
    explicitWebkincstarDatums || includeScheduledHistorical
  /** Tip lookback never invents (ADR 0048); only hist window / explicit CLI datums. */
  const inventDatums = new Set(
    explicitWebkincstarDatums ? webkincstarDatums : historicalDatums
  )
  const shouldFetchWebkincstar =
    !input.skipWebkincstar &&
    (Boolean(input.webkincstarTextByReport) || !input.offlineAkk)

  if (shouldFetchWebkincstar) {
    const calendarDaysAccum: PriceCalendarDay[] = []
    // Offline textByReport fixtures only cover one datum — fetch that primary once
    // unless an explicit multi-day / --datum list was provided.
    const datumsToFetch =
      input.webkincstarTextByReport &&
      !input.webkincstarDatum &&
      !(Array.isArray(input.webkincstarDatums) && input.webkincstarDatums.length > 0)
        ? [webkincstarPrimaryDatum]
        : webkincstarDatums

    for (const webkincstarDatum of datumsToFetch) {
      try {
        const fetched = await fetchWebkincstarSnapshots({
          datum: webkincstarDatum,
          rawDir: path.join(input.rawDir, 'webkincstar', webkincstarDatum),
          fetchImpl: input.fetchImpl,
          textByReport: input.webkincstarTextByReport,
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
            input.previous.priceCalendar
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
            const extraSeries = previousSeriesForJoin(input.previous)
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
                  index: input.akkResolveIndex,
                  budget: input.akkResolveBudget,
                  preferredFamily: u.family,
                  asOf: mergeSnapshotInput.asOf ?? normalizedOne.snapshot.asOf,
                  fetchImpl: input.fetchImpl
                })
                if (!hit.series && isAkkResolveDeferred(hit.via)) deferred = true
                if (!hit.series && u.id !== u.name) {
                  const byId = await resolveAkkSecurityByLabel(u.id, {
                    index: input.akkResolveIndex,
                    budget: input.akkResolveBudget,
                    preferredFamily: u.family,
                    asOf: mergeSnapshotInput.asOf ?? normalizedOne.snapshot.asOf,
                    fetchImpl: input.fetchImpl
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
                  if (!input.akkResolvedSeriesByKey.has(key)) {
                    input.akkResolvedSeriesByKey.set(key, {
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
                if (!input.akkResolvedSeriesByKey.has(key)) {
                  input.akkResolvedSeriesByKey.set(key, {
                    family: series.family,
                    id: series.id
                  })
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
            input.previous.priceCalendar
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
          input.previous.priceCalendar
        )
        webkincstarFetchFailedDays += appendable.length
        calendarDaysAccum.push(...appendable)
      }
    }

    if (calendarDaysAccum.length > 0) {
      priceCalendarUpdate = priceCalendarFileFromDays(calendarDaysAccum, input.generatedAt)
    }
  }

  return {
    mergeSnapshotInput,
    priceCalendarUpdate,
    webkincstarSoftFailed,
    webkincstarHasQuotes,
    webkincstarFetchFailedDays,
    webkincstarOverlaySkipped,
    webkincstarOverlaySkippedSeries: [...webkincstarOverlaySkippedSeriesByKey.values()].sort(
      (a, b) => a.family.localeCompare(b.family) || a.id.localeCompare(b.id)
    ),
    webkincstarSeriesInvented: webkincstarSeriesInventedByKey.size,
    webkincstarSeriesInventedSeries: [...webkincstarSeriesInventedByKey.values()].sort(
      (a, b) => a.family.localeCompare(b.family) || a.id.localeCompare(b.id)
    ),
    akkResolvedSeries: input.akkResolvedSeriesByKey.size,
    webkincstarHistoricalEnabled: shouldFetchWebkincstar ? webkincstarHistoricalEnabled : false,
    webkincstarHistoricalGateOpen: offeringGateOpen,
    webkincstarDatumsFetched: shouldFetchWebkincstar ? [...webkincstarDatums] : [],
    offeringBackfillFrontier,
    offeringBackfillFrontierHolders,
    offeringGateFrontier,
    offeringGateFrontierHolders,
    shouldFetchWebkincstar
  }
}
