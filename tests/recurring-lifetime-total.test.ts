import { describe, expect, it } from 'vitest'
import {
  clearRecurringLifetimeTotalCache,
  computeRecurringLifetimeTotal
} from '../public/recurrence.js'

describe('computeRecurringLifetimeTotal', () => {
  it('uses amount × occurrences without expand when endDate is absent', () => {
    clearRecurringLifetimeTotalCache()
    expect(
      computeRecurringLifetimeTotal({
        id: 'r1',
        startDate: '2024-01-01',
        occurrences: 24,
        period: '0 0 1 * *',
        amount: 1000,
        direction: 'outflow'
      })
    ).toBe(-24000)
  })

  it('expands endDate-bounded schedules and memoizes repeats', () => {
    clearRecurringLifetimeTotalCache()
    const definition = {
      id: 'r2',
      startDate: '2024-01-01',
      endDate: '2024-03-01',
      period: '0 0 1 * *',
      amount: 5,
      direction: 'outflow'
    }

    expect(computeRecurringLifetimeTotal(definition)).toBe(-15)
    expect(computeRecurringLifetimeTotal(definition)).toBe(-15)

    expect(
      computeRecurringLifetimeTotal({
        ...definition,
        amount: 10
      })
    ).toBe(-30)
  })

  it('returns undefined for open-ended schedules', () => {
    expect(
      computeRecurringLifetimeTotal({
        startDate: '2024-01-01',
        period: '0 0 1 * *',
        amount: 5,
        direction: 'inflow'
      })
    ).toBeUndefined()
  })
})
