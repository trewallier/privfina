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

  it('keeps mid-range BUBOR overlay when the series leads before the first fixing', () => {
    // Fixture 3M first fixing is 2026-08-19. Leading Jan–Jun days lack A(d); T is covered.
    const merged = mergeConstantCurrencyOverlays({
      cumulativeSeries: [
        { date: '2026-01-15', cumulativeTotal: 100, positionValue: 100 },
        { date: '2026-06-15', cumulativeTotal: 80, positionValue: 80 },
        { date: '2026-09-01', cumulativeTotal: 90, positionValue: 90 },
        { date: '2026-10-20', cumulativeTotal: 95, positionValue: 95 }
      ],
      referenceDate: '2026-09-01',
      buborTenor: '3M',
      inflationFile: null,
      buborFile: buborFixture
    })
    expect(merged[0].buborRebased).toBeUndefined()
    expect(merged[1].buborRebased).toBeUndefined()
    expect(merged[2].buborRebased).toBeCloseTo(90, 8)
    expect(merged[3].buborRebased).toEqual(expect.any(Number))
    expect(merged[3].buborRebased).not.toBe(95)
    expect(merged[0].cumulativeTotal).toBe(100)
  })

  it('suffix-truncates inflation after a mom coverage hole and skips leading gaps', () => {
    const thinInflation = {
      ...inflationFixture,
      series: {
        ...inflationFixture.series,
        mom: {
          cols: ['ym', 'pct'],
          rows: [
            ['2026-01', 0.2],
            ['2026-02', 0.1],
            // gap March
            ['2026-04', 0.3]
          ]
        }
      }
    }
    const merged = mergeConstantCurrencyOverlays({
      cumulativeSeries: [
        { date: '2025-12-15', cumulativeTotal: 10, positionValue: 10 },
        { date: '2026-01-15', cumulativeTotal: 20, positionValue: 20 },
        { date: '2026-02-15', cumulativeTotal: 30, positionValue: 30 },
        { date: '2026-03-15', cumulativeTotal: 40, positionValue: 40 },
        { date: '2026-04-15', cumulativeTotal: 50, positionValue: 50 }
      ],
      referenceDate: '2026-01-15',
      inflationFile: thinInflation,
      buborFile: null
    })
    expect(merged[0].inflationRebased).toBeUndefined()
    expect(merged[1].inflationRebased).toBeCloseTo(20, 8)
    expect(merged[2].inflationRebased).toEqual(expect.any(Number))
    // March is missing from the contiguous mom chain → suffix truncate (April not invented).
    expect(merged[3].inflationRebased).toBeUndefined()
    expect(merged[4].inflationRebased).toBeUndefined()
  })

  it('switches BUBOR tenor and changes the overlay when fixings differ', () => {
    const dualTenor = {
      ...buborFixture,
      series: {
        ...buborFixture.series,
        '3M': { cols: ['date', 'pct'], rows: [['2026-08-19', 5.5]] },
        '6M': { cols: ['date', 'pct'], rows: [['2026-08-19', 11.0]] }
      }
    }
    const series = [
      { date: '2026-09-01', cumulativeTotal: 100, positionValue: 100 },
      { date: '2026-09-10', cumulativeTotal: 110, positionValue: 110 }
    ]
    const threeM = mergeConstantCurrencyOverlays({
      cumulativeSeries: series,
      referenceDate: '2026-09-01',
      buborTenor: '3M',
      buborFile: dualTenor
    })
    const sixM = mergeConstantCurrencyOverlays({
      cumulativeSeries: series,
      referenceDate: '2026-09-01',
      buborTenor: '6M',
      buborFile: dualTenor
    })
    expect(threeM[0].buborRebased).toBeCloseTo(100, 8)
    expect(sixM[0].buborRebased).toBeCloseTo(100, 8)
    expect(threeM[1].buborRebased).not.toBeCloseTo(Number(sixM[1].buborRebased), 8)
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
