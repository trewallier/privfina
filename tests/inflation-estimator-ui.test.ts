import { describe, expect, it } from 'vitest'
import { inflationYearAveragesFromMonthly } from '../src/finance_engine/inflation'
import {
  buildInflationChartModel,
  formatYearlyInflationRaw,
  loadInflationAlgorithm,
  saveInflationAlgorithm
} from '../public/controller/inflation-model.js'
import inflationFixture from './fixtures/market-data/published/refs/inflation.json'
import reportFixture from './fixtures/market-data/published/refs/mnb-inflation-report.json'

describe('inflation estimator UI mapping', () => {
  it('plots KSH history, the selected estimate, and the published MNB range', () => {
    const model = buildInflationChartModel({
      inflationFile: inflationFixture,
      reportFile: reportFixture,
      algorithm: 'horizon-blend'
    })
    expect(model.lastObservationYm).toBe('2026-12')
    expect(model.series.some((row) => row.kshYoy === 5 && row.date === '2026-12-01')).toBe(true)
    const jan = model.series.find((row) => row.date === '2027-01-01')
    expect(jan?.estimateYoy).toEqual(expect.any(Number))
    expect(jan?.mnbYoy).toBe(2.5)
    expect(jan?.mnbLow).toBe(2)
    expect(jan?.mnbHigh).toBe(3)
    const quarter = model.series.find((row) => row.date === '2027-04-01')
    expect(quarter?.mnbLow).toBe(1.4)
    expect(quarter?.mnbHigh).toBe(4.8)
    const feb = model.series.find((row) => row.date === '2027-02-01')
    expect(feb?.mnbYoy).toBeGreaterThan(2.5)
    expect(feb?.mnbYoy).toBeLessThan(3.1)
  })

  it('changes the dashed estimate when the global algorithm changes', () => {
    const reverted = buildInflationChartModel({
      inflationFile: inflationFixture,
      reportFile: reportFixture,
      algorithm: 'mean-reversion'
    })
    const locf = buildInflationChartModel({
      inflationFile: inflationFixture,
      reportFile: reportFixture,
      algorithm: 'locf'
    })
    const revertedJan = reverted.series.find((row) => row.date === '2027-01-01')?.estimateYoy
    const locfJan = locf.series.find((row) => row.date === '2027-01-01')?.estimateYoy
    expect(locfJan).toBe(5)
    expect(revertedJan).not.toBe(locfJan)
  })

  it('formats calendar-year averages as inflation-linked decimal rates', () => {
    const averages = inflationYearAveragesFromMonthly([
      { ym: '2027-01', yoyPct: 3 },
      { ym: '2027-02', yoyPct: 5 }
    ])
    expect(averages).toEqual([{ year: '2027', inflationPct: 4, monthCount: 2 }])
    expect(formatYearlyInflationRaw(averages)).toBe('2027:0.0400')
  })

  it('persists the global algorithm outside the export envelope', () => {
    const memory = new Map<string, string>()
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value)
      }
    }
    expect(loadInflationAlgorithm(storage)).toBe('horizon-blend')
    expect(saveInflationAlgorithm('mean-reversion', storage)).toBe('mean-reversion')
    expect(loadInflationAlgorithm(storage)).toBe('mean-reversion')
  })
})
