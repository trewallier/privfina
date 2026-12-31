/**
 * Normalize MNB Inflation Report chapter-I XLSX, fan-chart text, and report text
 * into one published issue record (ADR 0062).
 */

import * as XLSX from 'xlsx'
import type {
  MnbInflationReportAnnualRow,
  MnbInflationReportIssue,
  MnbInflationReportMonthRow,
  MnbInflationReportQuarterRow,
  MnbInflationReportSourceFile
} from './types.ts'

export class NormalizeMnbInflationReportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NormalizeMnbInflationReportError'
  }
}

const MONTHS: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12'
}

export function parseHuNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw
  }
  if (raw == null) {
    return null
  }
  const text = String(raw).trim().replace(/\s+/g, '').replace(',', '.')
  if (!text || text === '-' || text === '–') {
    return null
  }
  const value = Number(text)
  return Number.isFinite(value) ? value : null
}

function sheetRows(workbook: XLSX.WorkBook, name: string): unknown[][] {
  const sheet = workbook.Sheets[name]
  if (!sheet) {
    return []
  }
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: '' })
}

function findSheet(workbook: XLSX.WorkBook, candidates: string[]): string | null {
  const lower = new Map(workbook.SheetNames.map((name) => [name.trim().toLowerCase(), name]))
  for (const candidate of candidates) {
    const hit = lower.get(candidate.toLowerCase())
    if (hit) {
      return hit
    }
  }
  return null
}

function cellText(value: unknown): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseMonthToken(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return `${raw.getUTCFullYear()}-${String(raw.getUTCMonth() + 1).padStart(2, '0')}`
  }
  const iso = parseQuarterDate(raw)
  if (iso) {
    return iso.slice(0, 7)
  }
  const text = cellText(raw)
  const match = /^([A-Za-z]{3})-(\d{2})$/.exec(text)
  if (!match) {
    return null
  }
  const month = MONTHS[match[1].toLowerCase()]
  if (!month) {
    return null
  }
  return `20${match[2]}-${month}`
}

function parseQuarterDate(raw: unknown): string | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const year = raw.getUTCFullYear()
    const month = String(raw.getUTCMonth() + 1).padStart(2, '0')
    const day = String(raw.getUTCDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const parsed = XLSX.SSF.parse_date_code(raw)
    if (!parsed) {
      return null
    }
    return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`
  }
  const text = cellText(raw)
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (iso) {
    return text
  }
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(text)
  if (!us) {
    return null
  }
  const year = us[3].length === 2 ? `20${us[3]}` : us[3]
  return `${year}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`
}

function roundPct(value: number): number {
  return Math.round(value * 10) / 10
}

/** Annual baseline inflation / core / GDP from chapter-I `alappálya-baseline`. */
export function parseBaselineAnnual(rows: unknown[][]): MnbInflationReportAnnualRow[] {
  let years: string[] = []
  let yearStart = -1
  let kinds: Array<'actual' | 'forecast'> = []
  let inflation: Array<number | null> = []
  let core: Array<number | null> = []
  let gdp: Array<number | null> = []

  const readValues = (row: unknown[]): Array<number | null> =>
    years.map((_, offset) => {
      const value = parseHuNumber(row[yearStart + offset])
      return value == null ? null : roundPct(value)
    })

  for (const row of rows) {
    const labels = row.map(cellText)
    if (years.length === 0) {
      const yearHits = labels
        .map((label, index) => ({ label, index }))
        .filter((hit) => /^\d{4}$/.test(hit.label))
      if (yearHits.length >= 2) {
        yearStart = yearHits[0].index
        for (let i = yearStart; i < labels.length; i += 1) {
          if (/^\d{4}$/.test(labels[i])) {
            years.push(labels[i])
          } else if (years.length > 0) {
            break
          }
        }
      }
      continue
    }
    if (kinds.length === 0) {
      const kindCells = years.map((_, offset) => labels[yearStart + offset] ?? '')
      if (kindCells.some((cell) => /tény|actual|előrejelzés|forecast/i.test(cell))) {
        let seenForecast = false
        kinds = kindCells.map((cell) => {
          if (/előrejelzés|forecast/i.test(cell)) {
            seenForecast = true
            return 'forecast'
          }
          if (/tény|actual/i.test(cell)) {
            return 'actual'
          }
          return seenForecast ? 'forecast' : 'actual'
        })
      }
      continue
    }

    const label = labels[1] || labels.find((item) => item.length > 0) || ''
    // Collect each series independently. Live 2026-03 lists Maginfláció before Infláció.
    if ((label === 'Infláció' || label === 'Inflation') && inflation.length === 0) {
      inflation = readValues(row)
    }
    if ((label === 'Maginfláció' || label === 'Core inflation') && core.length === 0) {
      core = readValues(row)
    }
    if (label === 'GDP' && gdp.length === 0) {
      gdp = readValues(row)
    }
  }

  const byYear: MnbInflationReportAnnualRow[] = []
  years.forEach((year, offset) => {
    const inflationPct = inflation[offset]
    if (inflationPct == null) {
      return
    }
    byYear.push({
      year,
      kind: kinds[offset] ?? 'forecast',
      inflationPct,
      coreInflationPct: core[offset] ?? null,
      gdpPct: gdp[offset] ?? null
    })
  })
  return byYear
}

/** Near-term monthly YoY forecast months from `c1-2` (uncertainty band present). */
export function parseMonthlyForecast(rows: unknown[][]): MnbInflationReportMonthRow[] {
  const out: MnbInflationReportMonthRow[] = []
  for (const row of rows) {
    const ym = parseMonthToken(row[0])
    if (!ym) {
      continue
    }
    const inflation = parseHuNumber(row[1])
    const lower = parseHuNumber(row[2])
    const band = parseHuNumber(row[3])
    if (inflation == null) {
      continue
    }
    const isForecast = band != null || (lower != null && Math.abs(lower - inflation) > 1e-9)
    if (!isForecast) {
      continue
    }
    const rowOut: MnbInflationReportMonthRow = { ym, yoyPct: roundPct(inflation) }
    if (lower != null && band != null) {
      rowOut.lowPct = roundPct(lower)
      rowOut.highPct = roundPct(lower + band)
    }
    out.push(rowOut)
  }
  return out
}

/** Quarterly fan-chart baseline where a forecast range is present (`c1-3`). */
export function parseQuarterlyForecast(rows: unknown[][]): {
  quarters: MnbInflationReportQuarterRow[]
  inflationTargetPct: number | null
} {
  const quarters: MnbInflationReportQuarterRow[] = []
  let inflationTargetPct: number | null = null
  for (const row of rows) {
    const date = parseQuarterDate(row[0])
    if (!date) {
      continue
    }
    const inflation = parseHuNumber(row[9])
    const fanBaseline = parseHuNumber(row[4])
    const target = parseHuNumber(row[12])
    if (target != null) {
      inflationTargetPct = target
    }
    // Forecast quarters publish a fan baseline offset; historical rows leave it blank.
    if (inflation == null || fanBaseline == null) {
      continue
    }
    const quarter: MnbInflationReportQuarterRow = { date, yoyPct: roundPct(inflation) }
    const lower90 = parseHuNumber(row[1])
    const stacked = [1, 2, 3, 4, 5, 6, 7, 8].map((index) => parseHuNumber(row[index]))
    if (lower90 != null && stacked.every((value) => value != null)) {
      const high = stacked.reduce((sum, value) => sum + (value ?? 0), 0)
      quarter.lowPct = roundPct(lower90)
      quarter.highPct = roundPct(high)
    }
    quarters.push(quarter)
  }
  return { quarters, inflationTargetPct }
}

/** Fallback headline annual table from fan-chart PDF text. */
export function parseFanChartAnnualText(text: string): MnbInflationReportAnnualRow[] {
  const normalized = text.replace(/\u00a0/g, ' ')
  const yearLine = normalized.match(/(20\d{2})(?:\s+(20\d{2})){1,5}/)
  if (!yearLine) {
    return []
  }
  const years = yearLine[0].trim().split(/\s+/)
  const infl = normalized.match(/Infláció\s*\(%\)\s*([0-9]+(?:[.,][0-9]+)?(?:\s+[0-9]+(?:[.,][0-9]+)?)*)/i)
  const gdp = normalized.match(
    /Gazdasági növekedés\s*\(%\)\s*([0-9]+(?:[.,][0-9]+)?(?:\s+[0-9]+(?:[.,][0-9]+)?)*)/i
  )
  if (!infl) {
    return []
  }
  const inflVals = infl[1].trim().split(/\s+/).map(parseHuNumber)
  const gdpVals = gdp ? gdp[1].trim().split(/\s+/).map(parseHuNumber) : []
  const rows: MnbInflationReportAnnualRow[] = []
  years.forEach((year, index) => {
    const inflationPct = inflVals[index]
    if (inflationPct == null) {
      return
    }
    rows.push({
      year,
      kind: 'forecast',
      inflationPct,
      coreInflationPct: null,
      gdpPct: gdpVals[index] ?? null
    })
  })
  return rows
}

export function normalizeReportText(text: string): string {
  return text
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function normalizeMnbInflationReportIssue(input: {
  id: string
  publishedOn: string
  issueUrl: string
  chapter1XlsxBytes?: Uint8Array | null
  chapter1Xlsx?: MnbInflationReportSourceFile | null
  reportTextHu?: string | null
  reportPdf?: MnbInflationReportSourceFile | null
  fanChartText?: string | null
  fanChartPdf?: MnbInflationReportSourceFile | null
}): MnbInflationReportIssue {
  let annual: MnbInflationReportAnnualRow[] = []
  let monthlyForecast: MnbInflationReportMonthRow[] = []
  let quarterlyForecast: MnbInflationReportQuarterRow[] = []
  let inflationTargetPct: number | null = null

  if (input.chapter1XlsxBytes && input.chapter1XlsxBytes.length > 0) {
    let workbook: XLSX.WorkBook
    try {
      workbook = XLSX.read(input.chapter1XlsxBytes, { type: 'array', cellDates: true })
    } catch (err) {
      throw new NormalizeMnbInflationReportError(
        `chapter-I XLSX parse failed: ${err instanceof Error ? err.message : String(err)}`
      )
    }
    const baselineName = findSheet(workbook, ['alappálya-baseline', 'alappalya-baseline'])
    if (baselineName) {
      annual = parseBaselineAnnual(sheetRows(workbook, baselineName))
    }
    const monthlyName = findSheet(workbook, ['c1-2'])
    if (monthlyName) {
      monthlyForecast = parseMonthlyForecast(sheetRows(workbook, monthlyName))
    }
    const fanName = findSheet(workbook, ['c1-3'])
    if (fanName) {
      const fan = parseQuarterlyForecast(sheetRows(workbook, fanName))
      quarterlyForecast = fan.quarters
      inflationTargetPct = fan.inflationTargetPct
    }
  }

  if (annual.length === 0 && input.fanChartText) {
    annual = parseFanChartAnnualText(input.fanChartText)
  }
  if (annual.filter((row) => row.kind === 'forecast').length === 0) {
    throw new NormalizeMnbInflationReportError(
      `Inflation Report ${input.id} produced no annual inflation forecast rows`
    )
  }

  const textHu = normalizeReportText(input.reportTextHu ?? '')
  if (!textHu) {
    throw new NormalizeMnbInflationReportError(`Inflation Report ${input.id} has empty report text`)
  }

  return {
    id: input.id,
    publishedOn: input.publishedOn,
    issueUrl: input.issueUrl,
    reportPdf: input.reportPdf ?? null,
    chapter1Xlsx: input.chapter1Xlsx ?? null,
    fanChartPdf: input.fanChartPdf ?? null,
    textHu,
    inflationTargetPct,
    annual,
    monthlyForecast,
    quarterlyForecast
  }
}
