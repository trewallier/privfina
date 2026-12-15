/**
 * Offerings stage for market-data ingest: listing fetch, PDF transcription,
 * archive merge, and ktv FIX coupon seed completeness.
 */
import { cashflowHasDefinedInterestRates, couponsFileFromAkkCashflow } from './cashflow-coupons.ts'
import {
  bucketOfferingResourceType,
  emptyOfferingSourceProgress,
  type OfferingPdfSeriesRef,
  type OfferingSourceProgress
} from './ci-ingest-summary.ts'
import { fetchAkkOfferingListings } from './fetch-akk-offerings.ts'
import { fetchOfferingPdfsForListings } from './fetch-offering-pdf.ts'
import { collectKtvFixCouponSeeds } from './ktv-fix-coupon-seed.ts'
import { couponsFileFromMakPaymentTable } from './mak-offering-coupons.ts'
import { couponsFileFromMappPaymentTable } from './mapp-offering-coupons.ts'
import type { MarketTreeState } from './merge.ts'
import {
  mergeOfferingsState,
  type SeriesIdentityEnrichment
} from './merge-offerings.ts'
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
import { type OfferingFamilyCode } from './offering-families.ts'
import { collectOfferingPdfRefreshCandidates } from './offering-pdf-refresh.ts'
import {
  classifyOfferingPdfText,
  extractIssueDate,
  parseOfferingPdfText
} from './parse-offering-pdf.ts'
import { pdfBytesToTextLayout } from './pdf-text.ts'
import {
  FAMILIES,
  type AkkEnvelope,
  type CouponsFile,
  type FamilyCode,
  type NormalizedSnapshot,
  type OfferingArchiveFile,
  type OfferingFile,
  type OfferingListingDiscoveryState,
  type SaleWindow
} from './types.ts'
import path from 'node:path'

export function logOfferingsSoftFail(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err)
  console.error(
    `[market-data] offerings soft-fail; keeping previous offerings/archive and continuing price publish: ${message}`
  )
}

export interface OfferingsStageInput {
  rawDir: string
  generatedAt: string
  offlineAkk: boolean
  previous: MarketTreeState
  catalog: AkkEnvelope
  combinedSnapshot: NormalizedSnapshot
  allampapirPricesByPaper: Record<string, unknown> | null
  offeringEnvelopesByFamily?: Partial<Record<OfferingFamilyCode, AkkEnvelope>>
  offeringBackfillEnvelopesByFamily?: Partial<Record<OfferingFamilyCode, AkkEnvelope>>
  offeringPdfTextByUuid?: Record<string, string>
  skipOfferings?: boolean
  reparseParseFailed?: boolean
  invalidateWordingCalendars?: boolean
  fetchImpl?: typeof fetch
}

export interface OfferingsStageResult {
  offeringsUpdated: boolean
  offeringsSoftFailed: boolean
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
  offeringsByFamily: Partial<Record<FamilyCode, Record<string, OfferingFile>>> | undefined
  offeringArchiveUpdate: OfferingArchiveFile | null | undefined
  offeringListingDiscovery: Partial<
    Record<OfferingFamilyCode, OfferingListingDiscoveryState>
  > | null
  seriesSaleWindows:
    | Array<{ family: FamilyCode; seriesId: string; saleWindow: SaleWindow }>
    | undefined
  seriesIdentityEnrichments: SeriesIdentityEnrichment[] | undefined
  couponUpsertsByFamily: Partial<Record<FamilyCode, Record<string, CouponsFile>>> | undefined
  invalidateWordingCalendars: boolean
}

export async function runOfferingsStage(
  input: OfferingsStageInput
): Promise<OfferingsStageResult> {
  const {
    rawDir,
    generatedAt,
    offlineAkk,
    previous,
    catalog,
    allampapirPricesByPaper,
    fetchImpl
  } = input
  const combined = { snapshot: input.combinedSnapshot }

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
    input.reparseParseFailed === true ||
    process.env.MARKET_REPARSE_PARSE_FAILED === '1' ||
    process.env.MARKET_REPARSE_PARSE_FAILED === 'true'
  const invalidateWordingCalendars =
    input.invalidateWordingCalendars === true ||
    process.env.MARKET_INVALIDATE_WORDING_CALENDARS === '1' ||
    process.env.MARKET_INVALIDATE_WORDING_CALENDARS === 'true'

  const shouldFetchOfferings =
    !input.skipOfferings &&
    (Boolean(input.offeringEnvelopesByFamily) || !offlineAkk)

  if (shouldFetchOfferings) {
    try {
      const offeringFamilies = input.offeringEnvelopesByFamily
        ? (Object.keys(input.offeringEnvelopesByFamily) as OfferingFamilyCode[])
        : undefined
      const fetched = await fetchAkkOfferingListings({
        rawDir: path.join(rawDir, 'offerings'),
        fetchImpl: fetchImpl,
        envelopesByFamily: input.offeringEnvelopesByFamily,
        backfillEnvelopesByFamily: input.offeringBackfillEnvelopesByFamily,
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
        const shouldDownloadPdfs = !offlineAkk || Boolean(fetchImpl)
        if (shouldDownloadPdfs && pdfQueueRows.length > 0) {
          const pdfResult = await fetchOfferingPdfsForListings(pdfQueueRows, knownByUuid, {
            rawDir: path.join(rawDir, 'offerings', 'pdf'),
            fetchImpl: fetchImpl,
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
              const injected = input.offeringPdfTextByUuid?.[uuidKey]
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


  return {
    offeringsUpdated,
    offeringsSoftFailed,
    offeringPdfsDownloaded,
    offeringPdfsPending,
    offeringPdfsParseFailed,
    offeringPdfsSkippedNoSchedule,
    offeringPdfsRefreshQueued,
    offeringPdfsRefreshDownloaded,
    offeringPdfsTranscribedSeries,
    offeringPdfsParseFailedSeries,
    offeringPdfsSkippedSeries,
    offeringTip,
    offeringBackfill,
    offeringUnattributed,
    offeringsByFamily,
    offeringArchiveUpdate,
    offeringListingDiscovery,
    seriesSaleWindows,
    seriesIdentityEnrichments,
    couponUpsertsByFamily,
    invalidateWordingCalendars
  }
}
