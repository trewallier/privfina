import { describe, expect, it } from 'vitest'
import { buildConfiguredRows } from '../public/render-list.js'
import { CashFlowDirection } from '../src/finance_engine/models'

describe('configured list premature sale display (ADR 0058)', () => {
  it('shows Sold settle date and net P/L as characteristic amount', () => {
    const rows = buildConfiguredRows(
      [],
      [],
      [
        {
          id: 'inv-1',
          instrumentType: 'investment',
          label: 'DKJ sold early',
          config: {
            saleDate: '2026-11-02',
            saleSettleDate: '2026-11-02',
            netProfitLossHuf: 1_502
          },
          generatedFlows: [
            {
              date: '2026-10-01',
              amount: 990_000,
              direction: CashFlowDirection.Outflow
            },
            {
              date: '2026-11-02',
              amount: 991_502,
              direction: CashFlowDirection.Inflow,
              description: 'Premature sale'
            }
          ]
        }
      ],
      () => true
    )

    expect(rows).toHaveLength(1)
    expect(rows[0].prematureSold).toBe(true)
    expect(rows[0].saleSettleDate).toBe('2026-11-02')
    expect(rows[0].endOrCount).toContain('Sold 2026-11-02')
    expect(rows[0].amount).toBe(1_502)
    expect(rows[0].direction).toBe('inflow')
  })
})
