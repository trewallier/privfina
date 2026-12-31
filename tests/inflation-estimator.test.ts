import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  estimateInflationSeries,
  HORIZON_BLEND_LONG_MONTHS,
  HORIZON_BLEND_SHORT_MONTHS
} from '../src/finance_engine/engine'

const fixtureInflation = JSON.parse(
  readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'fixtures/market-data/published/refs/inflation.json'),
    'utf8'
  )
) as {
  series: { yoy: { rows: Array<[string, number]> } }
  annualAverage: { rows: Array<[string, number]> }
}

/** Contiguous declining YoY history long enough for Holt and rho. */
function decliningYoyHistory(): Array<[string, number]> {
  const rows: Array<[string, number]> = []
  let year = 2024
  let month = 1
  let pct = 8
  for (let i = 0; i < 24; i += 1) {
    rows.push([`${year}-${String(month).padStart(2, '0')}`, Number(pct.toFixed(2))])
    pct -= 0.15
    month += 1
    if (month === 13) {
      month = 1
      year += 1
    }
  }
  return rows
}

const LAST_YM = '2025-12'
const LAST_YOY = decliningYoyHistory()[23][1]

describe('estimateInflationSeries history and fail-closed paths', () => {
  it('returns an empty series when YoY history is missing', () => {
    const result = estimateInflationSeries({
      yoyRows: [],
      granularity: 'month',
      timeframe: { kind: 'span', years: 1 }
    })
    expect(result.points).toEqual([])
    expect(result.lastObservationYm).toBeNull()
    expect(result.mnbOutlookUsed).toBe(false)
  })

  it('uses only the contiguous tip after a historical YoY gap', () => {
    const result = estimateInflationSeries({
      yoyRows: [
        ['2024-01', 6],
        ['2024-02', 5.5],
        ['2024-04', 4.2]
      ],
      granularity: 'month',
      timeframe: { kind: 'span', months: 2 },
      algorithm: 'locf'
    })
    expect(result.lastObservationYm).toBe('2024-04')
    expect(result.points.map((point) => point.ym)).toEqual(['2024-05', '2024-06'])
    expect(result.points.every((point) => point.yoyPct === 4.2)).toBe(true)
  })

  it('returns an empty series when fromDate is after untilDate', () => {
    const result = estimateInflationSeries({
      yoyRows: decliningYoyHistory(),
      granularity: 'month',
      timeframe: { kind: 'until', untilDate: '2026-03-31' },
      fromDate: '2026-06-01'
    })
    expect(result.points).toEqual([])
    expect(result.fromDate).toBe('2026-06-01')
    expect(result.untilDate).toBe('2026-03-31')
  })
})

describe('estimateInflationSeries timeframe', () => {
  const yoyRows = decliningYoyHistory()

  it('span of years starts the month after the last observation and covers whole months', () => {
    const result = estimateInflationSeries({
      yoyRows,
      granularity: 'month',
      timeframe: { kind: 'span', years: 1 },
      algorithm: 'locf'
    })
    expect(result.lastObservationYm).toBe(LAST_YM)
    expect(result.fromDate).toBe('2026-01-01')
    expect(result.untilDate).toBe('2026-12-31')
    expect(result.points).toHaveLength(12)
    expect(result.points[0]).toMatchObject({ date: '2026-01-01', ym: '2026-01', horizonMonths: 1 })
    expect(result.points[11].ym).toBe('2026-12')
  })

  it('until-date includes the month that contains the end day', () => {
    const result = estimateInflationSeries({
      yoyRows,
      granularity: 'month',
      timeframe: { kind: 'until', untilDate: '2026-03-15' },
      algorithm: 'locf'
    })
    expect(result.untilDate).toBe('2026-03-15')
    expect(result.points.map((point) => point.ym)).toEqual(['2026-01', '2026-02', '2026-03'])
  })
})

describe('estimateInflationSeries granularity', () => {
  const yoyRows = decliningYoyHistory()
  const base = {
    yoyRows,
    timeframe: { kind: 'until' as const, untilDate: '2026-01-14' },
    algorithm: 'locf' as const
  }

  it('month grain emits one point per overlapping month', () => {
    const result = estimateInflationSeries({ ...base, granularity: 'month' })
    expect(result.points).toHaveLength(1)
    expect(result.points[0]).toMatchObject({
      date: '2026-01-01',
      ym: '2026-01',
      yoyPct: LAST_YOY
    })
  })

  it('day grain holds the month YoY on every calendar day in the window', () => {
    const result = estimateInflationSeries({ ...base, granularity: 'day' })
    expect(result.points).toHaveLength(14)
    expect(result.points[0].date).toBe('2026-01-01')
    expect(result.points[13].date).toBe('2026-01-14')
    expect(result.points.every((point) => point.ym === '2026-01')).toBe(true)
    expect(result.points.every((point) => point.yoyPct === LAST_YOY)).toBe(true)
  })

  it('week grain emits ISO Mondays and holds the ISO-Thursday month YoY', () => {
    const result = estimateInflationSeries({ ...base, granularity: 'week' })
    // 2026-01-01 is Thursday; ISO week Monday is 2025-12-29. Window through 2026-01-14.
    expect(result.points.map((point) => point.date)).toEqual([
      '2025-12-29',
      '2026-01-05',
      '2026-01-12'
    ])
    expect(result.points.every((point) => point.yoyPct === LAST_YOY)).toBe(true)
    expect(result.points[0].ym).toBe('2026-01')
  })
})

describe('estimateInflationSeries algorithms', () => {
  const yoyRows = decliningYoyHistory()

  it('locf carries the last published YoY', () => {
    const result = estimateInflationSeries({
      yoyRows,
      granularity: 'month',
      timeframe: { kind: 'span', months: 6 },
      algorithm: 'locf'
    })
    expect(result.algorithm).toBe('locf')
    expect(result.points.every((point) => point.yoyPct === LAST_YOY)).toBe(true)
  })

  it('damped-holt continues a declining YoY path without exploding', () => {
    const result = estimateInflationSeries({
      yoyRows,
      granularity: 'month',
      timeframe: { kind: 'span', months: 6 },
      algorithm: 'damped-holt'
    })
    expect(result.points.every((point) => Number.isFinite(point.yoyPct))).toBe(true)
    expect(Math.abs(result.points[0].yoyPct - LAST_YOY)).toBeLessThan(0.25)
    expect(result.points[5].yoyPct).toBeLessThanOrEqual(result.points[0].yoyPct + 1e-9)
    expect(Math.abs(result.points[5].yoyPct - LAST_YOY)).toBeLessThan(1.5)
  })

  it('mean-reversion without MNB outlook uses KSH annualAverage as the anchor', () => {
    const result = estimateInflationSeries({
      yoyRows,
      annualAverageRows: [['2025', 4.0]],
      granularity: 'month',
      timeframe: { kind: 'span', years: 3 },
      algorithm: 'mean-reversion'
    })
    expect(result.mnbOutlookUsed).toBe(false)
    expect(result.longRunAnchorPct).toBe(4.0)
    const last = result.points[result.points.length - 1].yoyPct
    expect(Math.abs(last - 4.0)).toBeLessThan(Math.abs(LAST_YOY - 4.0))
  })

  it('mean-reversion glides toward injected MNB annual outlook years', () => {
    const result = estimateInflationSeries({
      yoyRows,
      granularity: 'month',
      timeframe: { kind: 'span', years: 3 },
      algorithm: 'mean-reversion',
      mnbOutlook: {
        publishedAt: '2026-12',
        annual: [
          { year: '2026', inflationPct: 3.6 },
          { year: '2027', inflationPct: 2.7 },
          { year: '2028', inflationPct: 2.5 }
        ],
        targetPct: 2.5
      }
    })
    expect(result.mnbOutlookUsed).toBe(true)
    expect(result.longRunAnchorPct).toBeNull()
    const dec2026 = result.points.find((point) => point.ym === '2026-12')
    const dec2028 = result.points.find((point) => point.ym === '2028-12')
    expect(dec2026).toBeDefined()
    expect(dec2028).toBeDefined()
    expect(Math.abs((dec2028?.yoyPct ?? 0) - 2.5)).toBeLessThan(
      Math.abs((dec2026?.yoyPct ?? 0) - 2.5)
    )
  })

  it('mean-reversion does not jump away when the MNB outlook steps at a year boundary', () => {
    const history: Array<[string, number]> = []
    for (let i = 0; i < 18; i += 1) {
      const month = (i % 12) + 1
      const year = 2025 + Math.floor(i / 12)
      history.push([`${year}-${String(month).padStart(2, '0')}`, 5])
    }
    expect(history.at(-1)).toEqual(['2026-06', 5])
    const result = estimateInflationSeries({
      yoyRows: history,
      granularity: 'month',
      timeframe: { kind: 'until', untilDate: '2027-01-31' },
      algorithm: 'mean-reversion',
      mnbOutlook: {
        publishedAt: '2026-12',
        annual: [
          { year: '2026', inflationPct: 1.7 },
          { year: '2027', inflationPct: 3.6 },
          { year: '2028', inflationPct: 2.7 }
        ]
      }
    })
    const dec = result.points.find((point) => point.ym === '2026-12')
    const jan = result.points.find((point) => point.ym === '2027-01')
    expect(dec).toBeDefined()
    expect(jan).toBeDefined()
    expect(dec!.yoyPct).toBeLessThan(5)
    expect(dec!.yoyPct).toBeGreaterThan(1.7)
    // January follows the 2027 anchor plus the decayed gap. It must not jump
    // above the last YoY or away from the new year's outlook.
    expect(jan!.yoyPct).toBeLessThan(5)
    expect(jan!.yoyPct).toBeGreaterThan(3.6)
    expect(Math.abs(jan!.yoyPct - 3.6)).toBeLessThan(Math.abs(5 - 3.6))
    expect(jan!.yoyPct).toBeLessThan(dec!.yoyPct + 2)
  })

  it('horizon-blend matches damped-holt on the short window and mean-reversion at the long end', () => {
    const common = {
      yoyRows,
      annualAverageRows: [['2025', 3.0]] as Array<[string, number]>,
      granularity: 'month' as const,
      timeframe: { kind: 'span' as const, months: 24 }
    }
    const blend = estimateInflationSeries({ ...common, algorithm: 'horizon-blend' })
    const holt = estimateInflationSeries({ ...common, algorithm: 'damped-holt' })
    const reverted = estimateInflationSeries({ ...common, algorithm: 'mean-reversion' })

    expect(blend.algorithm).toBe('horizon-blend')
    for (let h = 1; h <= HORIZON_BLEND_SHORT_MONTHS; h += 1) {
      expect(blend.points[h - 1].yoyPct).toBeCloseTo(holt.points[h - 1].yoyPct, 10)
    }
    const longIndex = HORIZON_BLEND_LONG_MONTHS - 1
    expect(blend.points[longIndex].yoyPct).toBeCloseTo(reverted.points[longIndex].yoyPct, 10)
    const mid = blend.points[HORIZON_BLEND_SHORT_MONTHS].yoyPct
    const holtMid = holt.points[HORIZON_BLEND_SHORT_MONTHS].yoyPct
    const revMid = reverted.points[HORIZON_BLEND_SHORT_MONTHS].yoyPct
    expect(mid).toBeGreaterThan(Math.min(holtMid, revMid) - 1e-12)
    expect(mid).toBeLessThan(Math.max(holtMid, revMid) + 1e-12)
  })

  it('consumes the published KSH inflation fixture shape without inventing months', () => {
    const result = estimateInflationSeries({
      yoyRows: fixtureInflation.series.yoy.rows,
      annualAverageRows: fixtureInflation.annualAverage.rows,
      granularity: 'month',
      timeframe: { kind: 'span', months: 3 },
      algorithm: 'locf'
    })
    expect(result.lastObservationYm).toBe('2026-12')
    expect(result.points.map((point) => point.ym)).toEqual(['2027-01', '2027-02', '2027-03'])
    expect(result.points.every((point) => point.yoyPct === 5)).toBe(true)
    expect(result.mnbOutlookUsed).toBe(false)
    expect(result.longRunAnchorPct).toBe(4)
  })

  it('defaults to horizon-blend', () => {
    const result = estimateInflationSeries({
      yoyRows,
      granularity: 'month',
      timeframe: { kind: 'span', months: 1 }
    })
    expect(result.algorithm).toBe('horizon-blend')
  })
})
