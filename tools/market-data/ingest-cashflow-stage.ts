/**
 * Cashflow stage for market-data ingest: ÁKK getCashflow queue (ADR 0049) and
 * ADR 0050 wording-calendar scrub / cashflow calendar restore.
 */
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
  collectCashflowCouponUpserts,
  mergeCouponUpsertsPreferring
} from './cashflow-coupons.ts'
import type { MarketTreeState } from './merge.ts'
import {
  applyCashflowCalendarsToOfferings,
  clearUnknownSourceOfferingCalendars
} from './offering-calendars.ts'
import { OFFERING_FAMILIES } from './offering-families.ts'
import {
  type AkkEnvelope,
  type CashflowArchiveFile,
  type CashflowFile,
  type CouponsFile,
  type FamilyCode,
  type NormalizedSnapshot,
  type OfferingFile,
  MAX_CASHFLOW_FETCHES_PER_RUN
} from './types.ts'
import path from 'node:path'

const CASHFLOW_FAMILIES: FamilyCode[] = ['dkj', 'pmap', 'bmap', 'ktv']

export interface CashflowStageInput {
  rawDir: string
  generatedAt: string
  offlineAkk: boolean
  previous: MarketTreeState
  mergeSnapshotInput: NormalizedSnapshot
  offeringsByFamily: Partial<Record<FamilyCode, Record<string, OfferingFile>>> | undefined
  couponUpsertsByFamily: Partial<Record<FamilyCode, Record<string, CouponsFile>>> | undefined
  cashflowEnvelopesBySeriesId?: Record<string, AkkEnvelope>
  skipCashflows?: boolean
  invalidateWordingCalendars: boolean
  fetchImpl?: typeof fetch
}

export interface CashflowStageResult {
  cashflowArchiveUpdate: CashflowArchiveFile | null | undefined
  cashflowUpsertsByFamily: Partial<Record<FamilyCode, Record<string, CashflowFile>>> | undefined
  couponUpsertsByFamily: Partial<Record<FamilyCode, Record<string, CouponsFile>>> | undefined
  offeringsByFamily: Partial<Record<FamilyCode, Record<string, OfferingFile>>> | undefined
  offeringsUpdated: boolean
  cashflowsEnqueued: number
  cashflowsFetched: number
  cashflowsFailed: number
  cashflowsBacklog: number
  wordingCalendarsCleared: number
  cashflowCalendarsRestored: number
}

export async function runCashflowStage(
  input: CashflowStageInput
): Promise<CashflowStageResult> {
  const {
    rawDir,
    generatedAt,
    offlineAkk,
    previous,
    mergeSnapshotInput,
    fetchImpl
  } = input
  let offeringsByFamily = input.offeringsByFamily
  let couponUpsertsByFamily = input.couponUpsertsByFamily
  let offeringsUpdated = false
  const invalidateWordingCalendars = input.invalidateWordingCalendars

  // ADR 0049: ÁKK getCashflow queue (≤20/run) for tip catalog series.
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

  if (!input.skipCashflows) {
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
        let envelope = input.cashflowEnvelopesBySeriesId?.[doc.seriesId]
        if (!envelope) {
          if (offlineAkk) {
            // Offline fixture runs: only drain series with explicit envelopes;
            // leave others pending for a later live run.
            continue
          }
          const fetched = await fetchAkkCashflow({
            longName: doc.seriesId,
            rawDir: path.join(rawDir, 'cashflows'),
            fetchImpl: fetchImpl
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


  return {
    cashflowArchiveUpdate,
    cashflowUpsertsByFamily,
    couponUpsertsByFamily,
    offeringsByFamily,
    offeringsUpdated,
    cashflowsEnqueued,
    cashflowsFetched,
    cashflowsFailed,
    cashflowsBacklog,
    wordingCalendarsCleared,
    cashflowCalendarsRestored
  }
}
