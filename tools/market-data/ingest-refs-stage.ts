/**
 * Refs-stage plumbing for market-data ingest: retailInterest (soft-fail),
 * KSH inflation, MNB BUBOR, and MNB settlement calendar.
 */
import { CsrfSession } from './fetch-allampapir.ts'
import { fetchKshInflationCsv } from './fetch-ksh-inflation.ts'
import { fetchMnbBuborXls } from './fetch-mnb-bubor.ts'
import {
  discoverSettlementCalendarFiles,
  fetchMnbSettlementCalendars,
  pickLatestSettlementCalendarFile
} from './fetch-mnb-settlement-calendar.ts'
import { fetchRetailInterestSnapshots } from './fetch-retail-interest.ts'
import { budapestTodayIso } from './fetch-webkincstar.ts'
import type { MarketTreeState } from './merge.ts'
import { normalizeKshInflationCsv } from './normalize-ksh-inflation.ts'
import { normalizeMnbBuborXls } from './normalize-mnb-bubor.ts'
import { normalizeSettlementCalendars } from './normalize-mnb-settlement-calendar.ts'
import { normalizeRetailInterestEnvelope } from './normalize-retail-interest.ts'
import {
  FAMILIES,
  type AllampapirEnvelope,
  type BuborFile,
  type InflationFile,
  type RetailInterestFile,
  type SettlementCalendarFile
} from './types.ts'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

export function logRetailInterestSoftFail(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err)
  console.error(
    `[market-data] retailInterest soft-fail; keeping previous coupons and continuing price publish: ${message}`
  )
}

export interface RetailInterestStageInput {
  rawDir: string
  generatedAt: string
  offlineAkk: boolean
  retailInterestEnvelope?: AllampapirEnvelope
  skipRetailInterest?: boolean
  skipAllampapir?: boolean
  allampapirSession?: CsrfSession
  fetchImpl?: typeof fetch
}

export interface RetailInterestStageResult {
  /** undefined = keep previous; file = replace (including empty rows). */
  retailInterestUpdate: RetailInterestFile | undefined
  retailInterestSoftFailed: boolean
}

/** Fetch/normalize retailInterest before tip load (empty-row soft-fail runs later). */
export async function resolveRetailInterestUpdate(
  input: RetailInterestStageInput
): Promise<RetailInterestStageResult> {
  let retailInterestUpdate: RetailInterestFile | undefined
  let retailInterestSoftFailed = false
  if (input.retailInterestEnvelope) {
    retailInterestUpdate = normalizeRetailInterestEnvelope(input.retailInterestEnvelope, {
      generatedAt: input.generatedAt
    })
  } else if (!input.skipRetailInterest && !input.skipAllampapir && !input.offlineAkk) {
    try {
      const fetched = await fetchRetailInterestSnapshots({
        rawDir: path.join(input.rawDir, 'allampapir'),
        fetchImpl: input.fetchImpl,
        session: input.allampapirSession
      })
      retailInterestUpdate = normalizeRetailInterestEnvelope(fetched.envelope, {
        generatedAt: input.generatedAt
      })
    } catch (err) {
      // Soft-fail: kamatok outage must not block ÁKK / price publishes (ADR 0036).
      logRetailInterestSoftFail(err)
      retailInterestSoftFailed = true
    }
  }
  return { retailInterestUpdate, retailInterestSoftFailed }
}

/**
 * Empty successful live retailInterest is treated like soft-fail: keep previous
 * coupons unless this is an intentional full wipe (previous also had no coupons /
 * no retail).
 */
export function applyEmptyRetailInterestSoftFail(
  retailInterestUpdate: RetailInterestFile | undefined,
  retailInterestSoftFailed: boolean,
  previous: MarketTreeState
): RetailInterestStageResult {
  if (retailInterestUpdate !== undefined && retailInterestUpdate.rows.length === 0) {
    const previousHadCoupons = FAMILIES.some(
      (family) => Object.keys(previous.families[family].coupons).length > 0
    )
    const previousHadRetail = Boolean(previous.retailInterest?.rows?.length)
    if (previousHadCoupons || previousHadRetail) {
      logRetailInterestSoftFail(
        new Error('retailInterest returned zero rows; keeping previous coupons/offered')
      )
      return { retailInterestUpdate: undefined, retailInterestSoftFailed: true }
    }
  }
  return { retailInterestUpdate, retailInterestSoftFailed }
}

export interface InflationStageInput {
  rawDir: string
  generatedAt: string
  offlineAkk: boolean
  inflationCsvPath?: string
  inflationCsvBytes?: Uint8Array
  skipInflation?: boolean
  fetchImpl?: typeof fetch
}

/** undefined = keep previous; file = append-first merge. */
export async function resolveInflationUpdate(
  input: InflationStageInput
): Promise<InflationFile | undefined> {
  if (input.inflationCsvBytes) {
    return normalizeKshInflationCsv(input.inflationCsvBytes, {
      generatedAt: input.generatedAt
    })
  }
  if (input.inflationCsvPath) {
    const bytes = new Uint8Array(await readFile(input.inflationCsvPath))
    return normalizeKshInflationCsv(bytes, { generatedAt: input.generatedAt })
  }
  if (!input.skipInflation && !input.offlineAkk) {
    // Live / non-fixture runs: hard-fail on KSH fetch or normalize (ADR 0037).
    const fetched = await fetchKshInflationCsv({
      rawDir: path.join(input.rawDir, 'ksh'),
      fetchImpl: input.fetchImpl
    })
    return normalizeKshInflationCsv(fetched.csvBytes, {
      generatedAt: input.generatedAt,
      csvUrl: fetched.csvUrl
    })
  }
  return undefined
}

export interface BuborStageInput {
  rawDir: string
  generatedAt: string
  offlineAkk: boolean
  buborXlsPath?: string
  buborXlsBytes?: Uint8Array
  skipBubor?: boolean
  fetchImpl?: typeof fetch
}

/** undefined = keep previous; file = append-first merge. */
export async function resolveBuborUpdate(
  input: BuborStageInput
): Promise<BuborFile | undefined> {
  if (input.buborXlsBytes) {
    return normalizeMnbBuborXls(input.buborXlsBytes, { generatedAt: input.generatedAt })
  }
  if (input.buborXlsPath) {
    const bytes = new Uint8Array(await readFile(input.buborXlsPath))
    return normalizeMnbBuborXls(bytes, { generatedAt: input.generatedAt })
  }
  if (!input.skipBubor && !input.offlineAkk) {
    // Live / non-fixture runs: hard-fail on MNB fetch or normalize (ADR 0045).
    const fetched = await fetchMnbBuborXls({
      rawDir: path.join(input.rawDir, 'mnb'),
      fetchImpl: input.fetchImpl
    })
    return normalizeMnbBuborXls(fetched.xlsBytes, {
      generatedAt: input.generatedAt,
      xlsUrl: fetched.xlsUrl
    })
  }
  return undefined
}

export interface SettlementCalendarStageInput {
  rawDir: string
  generatedAt: string
  offlineAkk: boolean
  previous: MarketTreeState
  settlementCalendarDir?: string
  settlementCalendarYears?: number[]
  skipSettlementCalendar?: boolean
  fetchImpl?: typeof fetch
}

/** undefined = keep previous; file = year-replace merge (ADR 0046). */
export async function resolveSettlementCalendarUpdate(
  input: SettlementCalendarStageInput
): Promise<SettlementCalendarFile | undefined> {
  if (input.skipSettlementCalendar) return undefined

  const tipYears = input.previous.settlementCalendar?.years.map((y) => y.year) ?? []
  const currentYear = Number(budapestTodayIso().slice(0, 4))
  // Required: current + prior year (must be on hub). Optional: next year + tip years
  // not already required — missing optional years soft-skip so tip blocks stay (ADR 0046).
  const requiredYears =
    input.settlementCalendarYears ?? [currentYear - 1, currentYear]
  const optionalYears = input.settlementCalendarYears
    ? []
    : [...new Set([currentYear + 1, ...tipYears])].filter((y) => !requiredYears.includes(y))

  if (input.settlementCalendarDir) {
    const hubHtml = await readFile(
      path.join(input.settlementCalendarDir, 'hub.html'),
      'utf8'
    )
    const xlsxByFileName: Record<string, Uint8Array> = {}
    const discovered = discoverSettlementCalendarFiles(hubHtml)
    const wantYears = [...new Set([...requiredYears, ...optionalYears])]
    for (const year of wantYears) {
      const pick = pickLatestSettlementCalendarFile(discovered, year)
      if (!pick) continue
      const bytes = new Uint8Array(
        await readFile(path.join(input.settlementCalendarDir, pick.fileName))
      )
      xlsxByFileName[pick.fileName] = bytes
    }
    const fetched = await fetchMnbSettlementCalendars({
      rawDir: path.join(input.rawDir, 'mnb-settlement'),
      requiredYears,
      optionalYears,
      hubHtml,
      xlsxByFileName,
      fetchImpl: input.fetchImpl
    })
    return normalizeSettlementCalendars(fetched.fetched, {
      generatedAt: input.generatedAt,
      hubUrl: fetched.hubUrl
    })
  }

  if (!input.offlineAkk) {
    // Live / non-fixture runs: hard-fail hub/required years / normalize; optional soft-skip.
    const fetched = await fetchMnbSettlementCalendars({
      rawDir: path.join(input.rawDir, 'mnb-settlement'),
      requiredYears,
      optionalYears,
      fetchImpl: input.fetchImpl
    })
    return normalizeSettlementCalendars(fetched.fetched, {
      generatedAt: input.generatedAt,
      hubUrl: fetched.hubUrl
    })
  }

  return undefined
}
