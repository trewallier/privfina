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

  it('keeps buy purchase cost when ADR 0059 full exit empties generated flows', () => {
    const rows = buildConfiguredRows(
      [],
      [],
      [
        {
          id: 'buy-1',
          instrumentType: 'investment',
          label: 'DKJ',
          config: {
            principal: 2_000_000,
            remainingFaceHuf: 0,
            saleSettleDate: '2026-04-29',
            netProfitLossHuf: 0,
            lifecycleSourceFlows: [
              {
                date: '2026-02-09',
                amount: 1_966_624,
                direction: 'outflow'
              },
              {
                date: '2026-05-27',
                amount: 2_000_000,
                direction: 'inflow'
              }
            ]
          },
          generatedFlows: []
        },
        {
          id: 'sell-1',
          instrumentType: 'investment',
          label: 'DKJ sale',
          config: {
            legKind: 'premature-sale',
            saleSettleDate: '2026-04-29',
            saleFaceHuf: 2_000_000,
            saleProceedsHuf: 1_989_400
          },
          generatedFlows: [
            {
              date: '2026-04-29',
              amount: 1_989_400,
              direction: 'inflow'
            }
          ]
        }
      ],
      () => true
    )

    expect(rows).toHaveLength(2)
    expect(rows[0].amount).toBe(-1_966_624)
    expect(rows[0].direction).toBe('outflow')
    expect(rows[0].startOrDate).toBe('2026-02-09')
    expect(rows[0].originalFaceHuf).toBe(2_000_000)
    expect(rows[0].remainingFaceHuf).toBe(0)
    expect(rows[1].amount).toBe(1_989_400)
    expect(rows[1].isSaleLeg).toBe(true)
  })
})
