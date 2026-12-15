import { describe, expect, it } from 'vitest'
import {
  buildBuborAccumulation,
  buildMomChainIndex,
  buildMomChainIndexWithLocfProjection,
  buildRebasedSeries,
  buborFactorOnDay,
  buborObservationFrontier,
  cpiIndexOnDay,
  createDefaultConstantCurrencyRebasePolicy,
  lastIsoDayOfYearMonth,
  mergeRebasedOverlaysIntoCumulativeSeries
} from '../src/finance_engine/engine'

describe('buildMomChainIndex', () => {
  it('chains contiguous mom months from an arbitrary base', () => {
    const chain = buildMomChainIndex([
      ['2024-01', 1],
      ['2024-02', 2],
      ['2024-03', 0]
    ])
    expect(chain).toHaveLength(3)
    expect(chain[0]).toEqual({ ym: '2024-01', index: 101 })
    expect(chain[1].index).toBeCloseTo(101 * 1.02, 10)
    expect(chain[2].index).toBeCloseTo(101 * 1.02, 10)
  })

  it('stops at a calendar gap (no invent across missing months)', () => {
    const chain = buildMomChainIndex([
      ['2024-01', 1],
      ['2024-02', 1],
      ['2024-04', 1]
    ])
    expect(chain.map((point) => point.ym)).toEqual(['2024-01', '2024-02'])
  })
})

describe('cpiIndexOnDay', () => {
  const chain = buildMomChainIndex([
    ['2024-01', 0],
    ['2024-02', 1]
  ])

  it('uses month-step levels within the month', () => {
    expect(cpiIndexOnDay(chain, '2024-01-15')).toBe(100)
    expect(cpiIndexOnDay(chain, '2024-02-01')).toBeCloseTo(101, 10)
    expect(cpiIndexOnDay(chain, '2024-02-28')).toBeCloseTo(101, 10)
  })

  it('returns null for months absent from the chain', () => {
    expect(cpiIndexOnDay(chain, '2024-03-01')).toBeNull()
    expect(cpiIndexOnDay(chain, '2023-12-31')).toBeNull()
  })
})

describe('buildMomChainIndexWithLocfProjection', () => {
  it('extends past the tip with last mom % and reports observation frontier', () => {
    const projected = buildMomChainIndexWithLocfProjection(
      [
        ['2024-01', 1],
        ['2024-02', 2]
      ],
      { throughYm: '2024-04' }
    )
    expect(projected.lastObservationYm).toBe('2024-02')
    expect(projected.lastObservationDate).toBe('2024-02-29')
    expect(lastIsoDayOfYearMonth('2024-02')).toBe('2024-02-29')
    expect(projected.tipMomPct).toBe(2)
    expect(projected.chain.map((point) => point.ym)).toEqual([
      '2024-01',
      '2024-02',
      '2024-03',
      '2024-04'
    ])
    const feb = projected.chain[1].index
    expect(projected.chain[2].index).toBeCloseTo(feb * 1.02, 10)
    expect(projected.chain[3].index).toBeCloseTo(feb * 1.02 * 1.02, 10)
    expect(cpiIndexOnDay(projected.chain, '2024-04-15')).toBeCloseTo(projected.chain[3].index, 10)
  })

  it('leaves a historical mom gap as a hole (no tip LOCF into or across it)', () => {
    const projected = buildMomChainIndexWithLocfProjection(
      [
        ['2024-01', 1],
        ['2024-02', 1],
        ['2024-04', 5]
      ],
      { throughYm: '2024-05' }
    )
    expect(projected.lastObservationYm).toBe('2024-02')
    expect(projected.lastObservationDate).toBe('2024-02-29')
    // Contiguous prefix only; orphan April is not joined; tip LOCF does not invent Mar/Apr.
    expect(projected.chain.map((point) => point.ym)).toEqual(['2024-01', '2024-02'])
    expect(cpiIndexOnDay(projected.chain, '2024-03-15')).toBeNull()
    expect(cpiIndexOnDay(projected.chain, '2024-04-15')).toBeNull()
  })
})

describe('buborObservationFrontier', () => {
  it('returns the last fixing on or before the window end', () => {
    expect(
      buborObservationFrontier(
        [
          ['2024-01-01', 3.6],
          ['2024-01-10', 4.0],
          ['2024-02-01', 5.0]
        ],
        '2024-01-31'
      )
    ).toBe('2024-01-10')
    expect(buborObservationFrontier([['2024-02-01', 5.0]], '2024-01-31')).toBeNull()
  })
})

describe('buildBuborAccumulation', () => {
  it('compounds LOCF ACT/360 and snaps leading starts to the first fixing in-window', () => {
    const snapped = buildBuborAccumulation({
      fixings: [['2024-01-10', 3.6]],
      fromIso: '2024-01-01',
      toIso: '2024-01-12'
    })
    expect(snapped[0]).toEqual({ date: '2024-01-10', factor: 1 })
    expect(buborFactorOnDay(snapped, '2024-01-01')).toBeNull()
    expect(buborFactorOnDay(snapped, '2024-01-10')).toBe(1)

    const empty = buildBuborAccumulation({
      fixings: [['2024-01-20', 3.6]],
      fromIso: '2024-01-01',
      toIso: '2024-01-05'
    })
    expect(empty).toEqual([])

    const accum = buildBuborAccumulation({
      fixings: [
        ['2024-01-01', 3.6],
        ['2024-01-03', 7.2]
      ],
      fromIso: '2024-01-01',
      toIso: '2024-01-03'
    })
    expect(accum[0]).toEqual({ date: '2024-01-01', factor: 1 })
    // day 01→02 at 3.6%; day 02→03 at 3.6% (LOCF until 01-03 fixing applies on 01-03)
    expect(accum[1].factor).toBeCloseTo(1 * (1 + 3.6 / 100 / 360), 12)
    expect(accum[2].factor).toBeCloseTo(accum[1].factor * (1 + 3.6 / 100 / 360), 12)
    expect(buborFactorOnDay(accum, '2024-01-02')).toBeCloseTo(accum[1].factor, 12)
    expect(buborFactorOnDay(accum, '2024-01-04')).toBeNull()
  })
})

describe('buildRebasedSeries', () => {
  const policy = createDefaultConstantCurrencyRebasePolicy()

  it('rebases total-amount so value at T equals nominal', () => {
    const chain = buildMomChainIndex([
      ['2024-01', 0],
      ['2024-02', 10]
    ])
    const series = buildRebasedSeries({
      cumulativeSeries: [
        { date: '2024-01-15', cumulativeTotal: 1000 },
        { date: '2024-02-15', cumulativeTotal: 1100 }
      ],
      referenceDate: '2024-01-15',
      getIndexOnDay: (day) => cpiIndexOnDay(chain, day),
      policy
    })
    expect(series[0].value).toBeCloseTo(1000, 10)
    // I(T)=100, I(d)=110 → 1100 * 100/110
    expect(series[1].value).toBeCloseTo(1100 * (100 / 110), 10)
  })

  it('suffix-truncates when I(d) is missing after a good prefix', () => {
    const chain = buildMomChainIndex([['2024-01', 0]])
    const series = buildRebasedSeries({
      cumulativeSeries: [
        { date: '2024-01-10', cumulativeTotal: 50 },
        { date: '2024-02-10', cumulativeTotal: 60 }
      ],
      referenceDate: '2024-01-10',
      getIndexOnDay: (day) => cpiIndexOnDay(chain, day)
    })
    expect(series).toEqual([{ date: '2024-01-10', value: 50 }])
  })

  it('skips leading missing I(d) then emits mid-range coverage', () => {
    const indexByDay: Record<string, number> = {
      '2024-09-01': 100,
      '2024-09-15': 101,
      '2024-10-01': 102
    }
    const series = buildRebasedSeries({
      cumulativeSeries: [
        { date: '2024-01-15', cumulativeTotal: 10 },
        { date: '2024-06-15', cumulativeTotal: 20 },
        { date: '2024-09-15', cumulativeTotal: 30 },
        { date: '2024-10-01', cumulativeTotal: 40 },
        { date: '2024-11-01', cumulativeTotal: 50 }
      ],
      referenceDate: '2024-09-01',
      getIndexOnDay: (day) => indexByDay[day] ?? null
    })
    expect(series.map((point) => point.date)).toEqual(['2024-09-15', '2024-10-01'])
    expect(series[0].value).toBeCloseTo(30 * (100 / 101), 10)
    expect(series[1].value).toBeCloseTo(40 * (100 / 102), 10)
  })

  it('returns empty when I(T) cannot be formed', () => {
    expect(
      buildRebasedSeries({
        cumulativeSeries: [{ date: '2024-01-10', cumulativeTotal: 50 }],
        referenceDate: '2024-02-01',
        getIndexOnDay: () => null
      })
    ).toEqual([])
  })
})

describe('mergeRebasedOverlaysIntoCumulativeSeries', () => {
  it('attaches truncated overlay keys without inventing trailing points', () => {
    const merged = mergeRebasedOverlaysIntoCumulativeSeries(
      [
        { date: '2024-01-01', cumulativeTotal: 10, positionValue: 10 },
        { date: '2024-02-01', cumulativeTotal: 20, positionValue: 20 }
      ],
      {
        inflationRebased: [{ date: '2024-01-01', value: 9 }],
        buborRebased: [
          { date: '2024-01-01', value: 8 },
          { date: '2024-02-01', value: 7 }
        ]
      }
    )
    expect(merged[0].inflationRebased).toBe(9)
    expect(merged[0].buborRebased).toBe(8)
    expect(merged[1].inflationRebased).toBeUndefined()
    expect(merged[1].buborRebased).toBe(7)
    expect(merged[1].positionValue).toBe(20)
  })
})
