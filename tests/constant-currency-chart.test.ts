import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  mergeConstantCurrencyOverlays,
  momRowsFromInflationFile,
  fixingRowsFromBuborFile,
  listBuborTenors,
  DEFAULT_BUBOR_REBASE_TENOR
} from '../public/controller/constant-currency-chart.js'

const inflationFixture = JSON.parse(
  readFileSync(
    resolve(process.cwd(), 'tests/fixtures/market-data/published/refs/inflation.json'),
    'utf8'
  )
)
const buborFixture = JSON.parse(
  readFileSync(
    resolve(process.cwd(), 'tests/fixtures/market-data/published/refs/bubor.json'),
    'utf8'
  )
)

describe('constant-currency chart adapter', () => {
  it('extracts mom rows and bubor tenors from published files', () => {
    expect(momRowsFromInflationFile(inflationFixture)[0]?.[0]).toMatch(/^\d{4}-\d{2}$/)
    expect(listBuborTenors(buborFixture)).toContain(DEFAULT_BUBOR_REBASE_TENOR)
    expect(fixingRowsFromBuborFile(buborFixture, '3M').length).toBeGreaterThan(0)
  })

  it('merges inflation overlay and truncates without breaking total/position', () => {
    const merged = mergeConstantCurrencyOverlays({
      cumulativeSeries: [
        { date: '2026-01-15', cumulativeTotal: 100, positionValue: 100 },
        { date: '2026-06-15', cumulativeTotal: 80, positionValue: 80 }
      ],
      referenceDate: '2026-01-15',
      inflationFile: inflationFixture,
      buborFile: null
    })
    expect(merged[0].cumulativeTotal).toBe(100)
    expect(merged[0].positionValue).toBe(100)
    expect(merged[0].inflationRebased).toBeCloseTo(100, 8)
    expect(merged[1].inflationRebased).toEqual(expect.any(Number))
    expect(merged[1].buborRebased).toBeUndefined()
  })

  it('soft-fails to no overlay keys when refs are missing', () => {
    const merged = mergeConstantCurrencyOverlays({
      cumulativeSeries: [{ date: '2026-01-15', cumulativeTotal: 50, positionValue: 50 }],
      referenceDate: '2026-01-15',
      inflationFile: null,
      buborFile: null
    })
    expect(merged[0].inflationRebased).toBeUndefined()
    expect(merged[0].buborRebased).toBeUndefined()
    expect(merged[0].cumulativeTotal).toBe(50)
  })
})
