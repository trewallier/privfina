import { createHash } from 'node:crypto'
import type {
  BuborFile,
  CashflowArchiveFile,
  InflationFile,
  MnbInflationReportFile,
  OfferingArchiveFile,
  PriceCalendarFile,
  RetailInterestFile,
  SettlementCalendarFile
} from './types.ts'

/** Stable JSON for hashing (sorted object keys; arrays keep order). */
export function canonicalJson(value: unknown): string {
  return `${stableStringify(value)}\n`
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(',')}]`
  }
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`
}

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

export function digestCanonical(value: unknown): string {
  return sha256Hex(canonicalJson(value))
}

/**
 * Intermediate retail-interest content digest (excludes `generatedAt`).
 * Used by merge to decide whether to re-join coupons when a fresh stamp alone
 * arrives (ADR 0036 / 0038). Published digests hash joined `coupons/<id>.json`.
 */
export function retailInterestContentForDigest(file: RetailInterestFile): {
  schemaVersion: RetailInterestFile['schemaVersion']
  asOf: RetailInterestFile['asOf']
  rows: RetailInterestFile['rows']
} {
  return {
    schemaVersion: file.schemaVersion,
    asOf: file.asOf,
    rows: file.rows
  }
}

export function digestRetailInterest(file: RetailInterestFile): string {
  return digestCanonical(retailInterestContentForDigest(file))
}

/**
 * Inflation digest excludes `generatedAt` so a fresh stamp alone does not force
 * a market-data commit (ADR 0037 / digest-gated no-op).
 */
export function inflationContentForDigest(file: InflationFile): Omit<InflationFile, 'generatedAt'> {
  const { generatedAt: _generatedAt, ...rest } = file
  return rest
}

export function digestInflation(file: InflationFile): string {
  return digestCanonical(inflationContentForDigest(file))
}

/**
 * BUBOR digest excludes `generatedAt` so a fresh stamp alone does not force
 * a market-data commit (ADR 0045 / digest-gated no-op).
 */
export function buborContentForDigest(file: BuborFile): Omit<BuborFile, 'generatedAt'> {
  const { generatedAt: _generatedAt, ...rest } = file
  return rest
}

export function digestBubor(file: BuborFile): string {
  return digestCanonical(buborContentForDigest(file))
}

/**
 * Settlement-calendar digest excludes `generatedAt` so a stamp-only re-run does
 * not force a market-data commit (ADR 0046).
 */
export function settlementCalendarContentForDigest(
  file: SettlementCalendarFile
): Omit<SettlementCalendarFile, 'generatedAt'> {
  const { generatedAt: _generatedAt, ...rest } = file
  return rest
}

export function digestSettlementCalendar(file: SettlementCalendarFile): string {
  return digestCanonical(settlementCalendarContentForDigest(file))
}

/**
 * Price-calendar digest excludes `generatedAt` so a stamp-only re-run does not
 * force a market-data commit (ADR 0039).
 */
export function priceCalendarContentForDigest(
  file: PriceCalendarFile
): Omit<PriceCalendarFile, 'generatedAt'> {
  const { generatedAt: _generatedAt, ...rest } = file
  return rest
}

export function digestPriceCalendar(file: PriceCalendarFile): string {
  return digestCanonical(priceCalendarContentForDigest(file))
}

/**
 * Offering-archive digest excludes `generatedAt` so a stamp-only re-run does not
 * force a market-data commit (ADR 0041).
 */
export function offeringArchiveContentForDigest(
  file: OfferingArchiveFile
): Omit<OfferingArchiveFile, 'generatedAt'> {
  const { generatedAt: _generatedAt, ...rest } = file
  return rest
}

export function digestOfferingArchive(file: OfferingArchiveFile): string {
  return digestCanonical(offeringArchiveContentForDigest(file))
}

/**
 * Cashflow-archive digest excludes `generatedAt` so a stamp-only re-run does not
 * force a market-data commit (ADR 0049).
 */
export function cashflowArchiveContentForDigest(
  file: CashflowArchiveFile
): Omit<CashflowArchiveFile, 'generatedAt'> {
  const { generatedAt: _generatedAt, ...rest } = file
  return rest
}

export function digestCashflowArchive(file: CashflowArchiveFile): string {
  return digestCanonical(cashflowArchiveContentForDigest(file))
}

/** MNB Inflation Report digest excludes `generatedAt` (ADR 0062). */
export function mnbInflationReportContentForDigest(
  file: MnbInflationReportFile
): Omit<MnbInflationReportFile, 'generatedAt'> {
  const { generatedAt: _generatedAt, ...rest } = file
  return rest
}

export function digestMnbInflationReport(file: MnbInflationReportFile): string {
  return digestCanonical(mnbInflationReportContentForDigest(file))
}
