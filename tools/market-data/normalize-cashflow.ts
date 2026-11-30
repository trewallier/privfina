/**
 * Normalize ÁKK getCashflow envelopes into published CashflowFile rows (ADR 0049).
 */
import {
  CASHFLOW_COLS,
  CASHFLOW_DISCLAIMER,
  SCHEMA_VERSION,
  type AkkEnvelope,
  type AkkRow,
  type CashflowFile,
  type CashflowRow,
  type CashflowSourceMeta,
  type FamilyCode
} from './types.ts'

export class CashflowNormalizeError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CashflowNormalizeError'
  }
}

export const CASHFLOW_SOURCE_META: CashflowSourceMeta = {
  id: 'akk-getCashflow',
  host: 'www.akk.hu',
  query: 'getCashflow',
  disclaimer: CASHFLOW_DISCLAIMER
}

function asString(value: unknown): string | null {
  if (value == null) return null
  if (typeof value === 'string') {
    const t = value.trim()
    return t.length === 0 ? null : t
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return null
}

function isoDate(value: unknown): string | null {
  const s = asString(value)
  if (!s) return null
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(s)
  return m ? m[1]! : null
}

function asNumber(value: unknown): number | null {
  if (value == null || value === '') return null
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'string') {
    const t = value.trim().replace(/\s/g, '').replace(',', '.')
    if (t.length === 0) return null
    const n = Number(t)
    return Number.isFinite(n) ? n : null
  }
  return null
}

function asBool(value: unknown): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (typeof value === 'string') {
    const t = value.trim().toLowerCase()
    return t === 'true' || t === '1' || t === 'yes'
  }
  return false
}

function mapCashflowRow(row: AkkRow, seriesId: string): CashflowRow {
  const date = isoDate(row.date)
  if (!date) {
    throw new CashflowNormalizeError(`Missing cashflow date on ${seriesId}`)
  }
  return [
    date,
    asNumber(row.principal),
    asNumber(row.interest),
    asNumber(row.interestPayed),
    asBool(row.isInterest),
    asBool(row.isPrincipal)
  ]
}

/**
 * Build a published CashflowFile from a getCashflow envelope for one series.
 */
export function cashflowFileFromEnvelope(args: {
  seriesId: string
  family: FamilyCode
  envelope: AkkEnvelope
}): CashflowFile {
  const { seriesId, family, envelope } = args
  const status = envelope.meta?.status
  if (status && status !== 'OK') {
    throw new CashflowNormalizeError(
      `ÁKK getCashflow meta.status=${status} for ${seriesId}`
    )
  }
  if (!Array.isArray(envelope.data)) {
    throw new CashflowNormalizeError(`ÁKK getCashflow missing data[] for ${seriesId}`)
  }
  const rows: CashflowRow[] = []
  for (const raw of envelope.data) {
    if (!raw || typeof raw !== 'object') continue
    rows.push(mapCashflowRow(raw as AkkRow, seriesId))
  }
  rows.sort((a, b) => a[0].localeCompare(b[0]))
  return {
    schemaVersion: SCHEMA_VERSION,
    id: seriesId,
    family,
    source: { ...CASHFLOW_SOURCE_META },
    cols: [...CASHFLOW_COLS],
    rows
  }
}
