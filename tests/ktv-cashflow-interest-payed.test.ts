import { describe, expect, it } from 'vitest'
import {
  generateKtvFloatCouponFlows,
  scaleAkkInterestPayedHuf
} from '../src/finance_engine/instruments/ktv'

describe('ktv ÁKK interestPayed scaling (ADR 0049)', () => {
  it('scales 141 Ft / 10 000 face to principal multiples', () => {
    expect(
      scaleAkkInterestPayedHuf({ interestPayed: 141, principal: 10000, face: 10000 })
    ).toBe(141)
    expect(
      scaleAkkInterestPayedHuf({ interestPayed: 141, principal: 1000000, face: 10000 })
    ).toBe(14100)
  })

  it('uses getCashflow interestPayed for 2027/B next coupon when supplied', () => {
    const flows = generateKtvFloatCouponFlows(
      {
        principal: 1000000,
        annualCouponRatePct: 5.5,
        purchaseDate: '2026-10-22',
        issueDate: '2020-01-15',
        maturityDate: '2027-04-22',
        firstCouponDate: '2027-01-22',
        dayCountConvention: 'ACT/360',
        periodMonths: 3,
        face: 10000,
        paymentDates: ['2026-10-22', '2027-01-22', '2027-04-22'],
        akkCashflowInterestByPaymentIso: {
          '2027-01-22': { interestPayed: 141, interest: 5.5 }
        }
      },
      1000000,
      { '2027-01-22': 5.5 }
    )
    const coupon = flows.find((f) => f.date === '2027-01-22' && f.direction === 'inflow')
    expect(coupon?.amount).toBe(14100)
  })
})
