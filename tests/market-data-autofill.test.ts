import { describe, expect, it } from 'vitest'
import {
  MARKET_AUTOFILL_PROTECTED_FIELDS,
  budapestTodayIso,
  buildMarketAutofillPatch,
  couponsFileToCouponSchedule,
  mergeCouponScheduleWithOfferingPayments,
  pickModalCouponRatePct,
  marketableFieldsMissingFromPatch,
  deriveFirstCouponDate,
  deriveLastAvailabilityDate,
  deriveRemainingDays,
  deriveTermMonths,
  formatOfferingAttributionDisclaimer,
  formatPurchaseOutsideSaleWindowHint,
  formatQuoteForPurchaseHint,
  formatQuoteHistoryRangeHint,
  formatSeriesAvailabilityLabel,
  formatSeriesOptionLabel,
  formatSeriesMaturityStatusHint,
  isDateInSaleWindow,
  isSeriesAvailableOn,
  preferredPurchaseDateForSeries,
  parseSeriesNameYear,
  pickCouponRatePct,
  pickFirstOfferingPaymentDate,
  pickFirstCashflowInterestPaymentDate,
  pickPurchasePricePct,
  paymentDatesFromCashflow,
  akkCashflowInterestByPaymentIsoFromFile,
  inferMappCouponFrequencyMonths,
  resolveCommercialDayCountAutofill,
  resolveSaleWindow
} from '../public/controller/market-data-autofill.js'

describe('market-data-autofill', () => {
  it('derives DKJ term buckets and remaining days', () => {
    expect(deriveTermMonths('2025-12-23', '2026-12-23')).toBe(12)
    expect(deriveTermMonths('2026-07-29', '2026-11-25')).toBe(3)
    expect(deriveRemainingDays('2026-11-02', '2026-12-23')).toBe(51)
  })

  it('derives first coupon from maturity month/day schedule', () => {
    expect(deriveFirstCouponDate('2022-01-21', '2027-03-24', 12)).toBe('2022-03-24')
    expect(deriveFirstCouponDate('2017-10-03', '2028-03-22', 3)).toBe('2017-12-22')
    // Discriminating semi-annual vs annual anniversary (same for 3/6/12 on some mat dates).
    expect(deriveFirstCouponDate('2026-12-01', '2031-06-15', 6)).toBe('2026-12-15')
    expect(deriveFirstCouponDate('2026-12-01', '2031-06-15', 12)).toBe('2027-06-15')
  })

  it('prefers ask over bid for purchase price percent', () => {
    expect(pickPurchasePricePct({ ask: 99.35, bid: 99.15 })).toBe(99.35)
    expect(pickPurchasePricePct({ ask: null, bid: 99.615 })).toBe(99.615)
    expect(pickPurchasePricePct({ ask: null, bid: null })).toBeNull()
  })

  it('parses paper-name year and last-availability heuristic', () => {
    expect(parseSeriesNameYear('2027/I')).toBe(2027)
    expect(parseSeriesNameYear('D261223')).toBe(2026)
    expect(deriveLastAvailabilityDate({ name: '2027/I', issue: '2022-01-21' })).toBe(
      '2027-01-21'
    )
    expect(deriveLastAvailabilityDate({ name: 'D261223', issue: '2025-12-23' })).toBe(
      '2026-12-23'
    )
    expect(isSeriesAvailableOn({ name: '2027/I', issue: '2022-01-21' }, '2026-11-01')).toBe(
      true
    )
    expect(isSeriesAvailableOn({ name: '2027/I', issue: '2022-01-21' }, '2027-01-22')).toBe(
      false
    )
    expect(formatSeriesAvailabilityLabel({ name: '2028/N', issue: '2017-10-03' }, '2026-11-01')).toBe(
      '2028/N (available)'
    )
    expect(formatSeriesAvailabilityLabel({ name: '2020/A', issue: '2015-03-01' }, '2026-11-01')).toBe(
      '2020/A (past)'
    )
    expect(formatSeriesOptionLabel({ name: '2027/J', id: '2027/J', offered: true }, '2026-11-01')).toBe(
      '2027/J (available)'
    )
    expect(formatSeriesMaturityStatusHint({ status: 'matured' })).toBe('Matured')
    expect(budapestTodayIso(new Date('2026-11-01T12:00:00Z'))).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('prefers series.offered over name-year heuristic', () => {
    expect(isSeriesAvailableOn({ name: '2020/A', offered: true }, '2026-11-01')).toBe(true)
    expect(isSeriesAvailableOn({ name: '2027/J', offered: false }, '2026-11-01')).toBe(false)
    expect(
      formatSeriesAvailabilityLabel(
        { name: '2027/J', issue: '2022-09-30', offered: true },
        '2026-11-01'
      )
    ).toBe('2027/J (available)')
    expect(
      formatSeriesOptionLabel({ name: '2027/J', issue: '2022-09-30', offered: false }, '2026-11-01')
    ).toBe('2027/J (past)')
  })

  it('prefers saleWindow over offered / heuristic (ROADMAP §6l)', () => {
    const window = { from: '2022-01-21', to: '2023-01-20' }
    expect(isDateInSaleWindow('2022-06-01', window)).toBe(true)
    expect(isDateInSaleWindow('2023-01-21', window)).toBe(false)
    expect(resolveSaleWindow({ saleWindow: window }, null)).toEqual(window)
    expect(
      resolveSaleWindow({ saleWindow: { from: '2099-01-01', to: null } }, { saleWindow: window })
    ).toEqual(window)
    // offered true but outside sale window → past
    expect(
      isSeriesAvailableOn(
        { name: '2027/I', offered: true, saleWindow: window },
        '2026-11-01'
      )
    ).toBe(false)
    expect(
      formatSeriesOptionLabel(
        { name: '2027/I', offered: false, saleWindow: window },
        '2022-06-01'
      )
    ).toBe('2027/I (available)')
    expect(
      formatPurchaseOutsideSaleWindowHint('2026-11-01', window)
    ).toMatch(/outside the published primary sale window/)
    expect(formatPurchaseOutsideSaleWindowHint('2026-11-01', window)).toMatch(
      /secondary-market bid/
    )
    expect(formatPurchaseOutsideSaleWindowHint('2022-06-01', window)).toBe('')
    expect(formatQuoteForPurchaseHint('2026-11-02')).toBe('Quote for purchase 2026-11-02')
    expect(formatQuoteHistoryRangeHint({ from: '2026-11-02', to: '2026-11-24', count: 17 })).toBe(
      'Quotes 2026-11-02–2026-11-24 (17 days)'
    )
    expect(formatQuoteHistoryRangeHint({ from: '2026-11-02', to: '2026-11-02', count: 1 })).toBe(
      'Quotes published 2026-11-02 (1 day)'
    )
    expect(
      preferredPurchaseDateForSeries({
        series: { offered: false, saleWindow: window },
        todayIso: '2026-11-23',
        latestQuoteDate: '2026-11-02',
        currentPurchaseDate: '2026-11-23'
      })
    ).toBe('2026-11-02')
    // Empty purchase on a past series → latest quote day.
    expect(
      preferredPurchaseDateForSeries({
        series: { offered: false, saleWindow: window },
        todayIso: '2026-11-23',
        latestQuoteDate: '2026-11-02',
        currentPurchaseDate: ''
      })
    ).toBe('2026-11-02')
    // Intentional non-today purchase on a past series is preserved.
    expect(
      preferredPurchaseDateForSeries({
        series: { offered: false, saleWindow: window },
        todayIso: '2026-11-23',
        latestQuoteDate: '2026-11-02',
        currentPurchaseDate: '2026-10-15'
      })
    ).toBe('2026-10-15')
    // Offering saleWindow closes the series when series-adjacent window is absent.
    expect(
      preferredPurchaseDateForSeries({
        series: { offered: true },
        offering: { saleWindow: window },
        todayIso: '2026-11-23',
        latestQuoteDate: '2026-11-02',
        currentPurchaseDate: '2026-11-23'
      })
    ).toBe('2026-11-02')
    expect(
      preferredPurchaseDateForSeries({
        series: { offered: true, saleWindow: { from: '2026-01-01', to: null } },
        todayIso: '2026-11-23',
        latestQuoteDate: '2026-11-22',
        currentPurchaseDate: '2026-11-23'
      })
    ).toBe('2026-11-23')
    expect(pickFirstOfferingPaymentDate({ paymentDates: ['2023-03-24', '2022-03-24'] })).toBe(
      '2022-03-24'
    )
    expect(
      formatOfferingAttributionDisclaimer({
        source: { disclaimer: 'Informational transcription of a public offering document.' }
      })
    ).toMatch(/Informational transcription/)
  })

  it('always overwrites DKJ auto fields without sourcing settlement or amounts', () => {
    const { fields, sourced } = buildMarketAutofillPatch({
      family: 'dkj',
      series: { issue: '2025-12-23', mat: '2026-12-23' },
      quote: { d: '2026-11-02', ask: 99.35, bid: 99.15 },
      current: { settlementDate: '2026-11-02', faceValue: '100000' }
    })
    expect(fields).toEqual({
      maturityDate: '2026-12-23',
      termMonths: 12,
      purchasePricePct: 99.35,
      remainingDays: 51
    })
    expect(sourced).toEqual([
      'maturityDate',
      'termMonths',
      'purchasePricePct',
      'remainingDays'
    ])
    expect(fields).not.toHaveProperty('faceValue')
    expect(fields).not.toHaveProperty('settlementDate')
  })

  it('maps coupons file into scalar rate and couponSchedule for PMÁP/BMÁP', () => {
    const coupons = {
      cols: ['from', 'to', 'rate'],
      rows: [
        ['2025-03-24', '2026-03-23', 3.5],
        ['2026-03-24', '2027-03-23', 4.5]
      ]
    }
    expect(couponsFileToCouponSchedule(coupons)).toEqual([
      { from: '2025-03-24', to: '2026-03-23', rate: 3.5 },
      { from: '2026-03-24', to: '2027-03-23', rate: 4.5 }
    ])

    const pmap = buildMarketAutofillPatch({
      family: 'pmap',
      series: { issue: '2022-01-21', mat: '2027-03-24', offered: true },
      quote: { d: '2026-11-02', ask: 100.25, bid: 100.12, ay: 9.9, by: 9.8 },
      coupons,
      current: { principal: '1000000', purchaseDate: '2026-06-01' }
    })
    expect(pmap.fields.annualCouponRatePct).toBe(4.5)
    // Without offering paymentDates, still merge issue into the schedule.
    expect(pmap.fields.couponSchedule).toEqual([
      { from: '2022-01-21', to: '2025-03-23', rate: null },
      { from: '2025-03-24', to: '2026-03-23', rate: 3.5 },
      { from: '2026-03-24', to: '2027-03-23', rate: 4.5 }
    ])
    expect(pmap.fields.maturityDate).toBe('2027-03-24')
    expect(pmap.fields.issueDate).toBe('2022-01-21')
    expect(pmap.fields.firstCouponDate).toBe('2022-03-24')
    expect(pmap.softHints).toContain(
      'Full coupon calendar unavailable — offering payment dates missing.'
    )
    expect(pmap.fields).not.toHaveProperty('principal')
    expect(pmap.fields).not.toHaveProperty('purchaseDate')

    const bmap = buildMarketAutofillPatch({
      family: 'bmap',
      series: { issue: '2017-10-03', mat: '2028-03-22' },
      quote: { d: '2026-11-02', ask: 101.7, bid: 101.5, ay: 5.1, by: 5.2 },
      coupons: {
        cols: ['from', 'to', 'rate'],
        rows: [['2026-03-22', '2026-06-21', 5.47]]
      },
      current: { purchaseDate: '2026-04-01' }
    })
    expect(bmap.fields.annualCouponRatePct).toBe(5.47)
    expect(bmap.fields.couponSchedule).toEqual([
      { from: '2017-10-03', to: '2026-03-21', rate: null },
      { from: '2026-03-22', to: '2026-06-21', rate: 5.47 }
    ])
    expect(bmap.fields.maturityDate).toBe('2028-03-22')
    expect(bmap.fields.issueDate).toBe('2017-10-03')
    expect(bmap.fields.firstCouponDate).toBe('2017-12-22')

    // FixMÁP shares the annual (12-month) first-coupon derivation with PMÁP, not BMÁP's quarterly.
    const fixmap = buildMarketAutofillPatch({
      family: 'fixmap',
      series: { issue: '2026-08-03', mat: '2031-08-03', offered: true },
      quote: { d: '2027-02-03', ask: 100.1, bid: 100.0, ay: 6.6, by: 6.5 },
      coupons,
      current: { principal: '1000000', purchaseDate: '2027-02-03' }
    })
    expect(fixmap.fields.annualCouponRatePct).toBe(4.5)
    // Issue inserted mid-band clamps prior `to` to day-before-issue (no overlap).
    expect(fixmap.fields.couponSchedule).toEqual([
      { from: '2025-03-24', to: '2026-03-23', rate: 3.5 },
      { from: '2026-03-24', to: '2026-08-02', rate: 4.5 },
      { from: '2026-08-03', to: null, rate: 4.5 }
    ])
    expect(fixmap.fields.maturityDate).toBe('2031-08-03')
    expect(fixmap.fields.issueDate).toBe('2026-08-03')
    // Annual anniversary of mat month/day on/after issue (same as PMÁP path).
    expect(fixmap.fields.firstCouponDate).toBe('2026-08-03')
    expect(fixmap.fields).not.toHaveProperty('principal')
    expect(fixmap.fields).not.toHaveProperty('purchaseDate')

    // Newer MÁP Plusz defaults to annual (12) when offering spacing is absent.
    const mapp = buildMarketAutofillPatch({
      family: 'mapp',
      series: { issue: '2026-10-02', mat: '2031-11-27', offered: true },
      quote: { d: '2026-11-02', ask: 100.0, bid: 99.0, ay: 5.46, by: 5.69 },
      coupons,
      current: { principal: '1000000', purchaseDate: '2026-11-02' }
    })
    expect(mapp.fields.annualCouponRatePct).toBe(4.5)
    expect(mapp.fields.maturityDate).toBe('2031-11-27')
    expect(mapp.fields.issueDate).toBe('2026-10-02')
    expect(mapp.fields.couponFrequencyMonths).toBe(12)
    // Annual anniversary of mat month/day on/after issue (same date as 6-mo for this mat).
    expect(mapp.fields.firstCouponDate).toBe('2026-11-27')
    expect(mapp.fields).not.toHaveProperty('principal')
    expect(mapp.fields).not.toHaveProperty('purchaseDate')

    // Without offering, discriminating dates use annual default → 2027-06-15.
    const mappAnnualDefault = buildMarketAutofillPatch({
      family: 'mapp',
      series: { issue: '2026-12-01', mat: '2031-06-15', offered: true },
      quote: { d: '2026-12-10', ask: 100.0, bid: 99.0 },
      coupons,
      current: { principal: '1000000', purchaseDate: '2026-12-10' }
    })
    expect(mappAnnualDefault.fields.couponFrequencyMonths).toBe(12)
    expect(mappAnnualDefault.fields.firstCouponDate).toBe('2027-06-15')

    // Offering paymentDates ~6 months apart → older semi-annual cadence.
    const mappSemiFromOffering = buildMarketAutofillPatch({
      family: 'mapp',
      series: { issue: '2026-12-01', mat: '2031-06-15', offered: true },
      quote: { d: '2026-12-10', ask: 100.0, bid: 99.0 },
      coupons,
      offering: {
        paymentDates: ['2026-12-15', '2027-06-15', '2027-12-15']
      },
      current: { principal: '1000000', purchaseDate: '2026-12-10' }
    })
    expect(mappSemiFromOffering.fields.couponFrequencyMonths).toBe(6)
    expect(mappSemiFromOffering.fields.firstCouponDate).toBe('2026-12-15')

    // FixMÁP is quarterly (ÁKK negyedéves) — first maturity-anniversary step on/after issue.
    const fixmapQuarterlySameDates = buildMarketAutofillPatch({
      family: 'fixmap',
      series: { issue: '2026-12-01', mat: '2031-06-15', offered: true },
      quote: { d: '2026-12-10', ask: 100.0, bid: 99.0 },
      coupons,
      current: { principal: '1000000', purchaseDate: '2026-12-10' }
    })
    expect(fixmapQuarterlySameDates.fields.firstCouponDate).toBe('2026-12-15')

    // Babakötvény shares the annual (12-month) coupon-bearing path; no couponFrequencyMonths.
    const baba = buildMarketAutofillPatch({
      family: 'baba',
      series: { issue: '2026-02-02', mat: '2045-02-01', offered: true },
      quote: { d: '2026-08-01', ask: 100.0, bid: 99.5, ay: 7.4, by: 7.3 },
      coupons,
      offering: {
        paymentDates: ['2027-02-01', '2028-02-01', '2029-02-01']
      },
      current: { principal: '1000000', purchaseDate: '2026-08-01' }
    })
    expect(baba.fields.annualCouponRatePct).toBe(4.5)
    expect(baba.fields.maturityDate).toBe('2045-02-01')
    expect(baba.fields.issueDate).toBe('2026-02-02')
    expect(baba.fields.firstCouponDate).toBe('2027-02-01')
    expect(baba.fields).not.toHaveProperty('couponFrequencyMonths')
    expect(baba.fields).not.toHaveProperty('principal')
    expect(baba.fields).not.toHaveProperty('purchaseDate')

    const withOffering = buildMarketAutofillPatch({
      family: 'pmap',
      series: { issue: '2022-01-21', mat: '2027-03-24', dayCount: 'ACT/360' },
      quote: { d: '2026-11-02', ask: 100.25 },
      coupons,
      offering: {
        paymentDates: ['2022-04-01', '2023-03-24'],
        dayCount: 'ACT/365F'
      },
      current: { purchaseDate: '2026-06-01' }
    })
    expect(withOffering.fields.firstCouponDate).toBe('2022-04-01')
    expect(withOffering.fields.dayCountConvention).toBe('ACT/365F')

    const bmapActActOffering = buildMarketAutofillPatch({
      family: 'bmap',
      series: { issue: '2017-10-03', mat: '2028-03-22', dayCount: 'ACT/360' },
      quote: { d: '2026-11-02', ask: 101.7 },
      coupons,
      offering: { paymentDates: ['2026-03-22', '2026-06-22'], dayCount: 'ACT/ACT' },
      current: { purchaseDate: '2026-04-01' }
    })
    expect(bmapActActOffering.fields.dayCountConvention).toBe('ACT/360')
    expect(
      resolveCommercialDayCountAutofill(
        'pmap',
        { dayCount: 'ACT/ACT' },
        { dayCount: 'ACT/360' }
      )
    ).toBe('ACT/ACT')

    const dkjActActOffering = buildMarketAutofillPatch({
      family: 'dkj',
      series: { issue: '2026-01-01', mat: '2026-12-23', dayCount: 'ACT/360' },
      quote: { d: '2026-11-02', ask: 98.5 },
      offering: { dayCount: 'ACT/ACT' },
      current: { settlementDate: '2026-11-02' }
    })
    expect(dkjActActOffering.fields.dayCountConvention).toBe('ACT/360')
  })

  it('infers MÁP Plusz couponFrequencyMonths from offering payment spacing', () => {
    expect(inferMappCouponFrequencyMonths(null)).toBe(12)
    expect(inferMappCouponFrequencyMonths({ paymentDates: ['2027-11-27'] })).toBe(12)
    expect(
      inferMappCouponFrequencyMonths({
        paymentDates: ['2027-11-27', '2028-11-27', '2029-11-27']
      })
    ).toBe(12)
    expect(
      inferMappCouponFrequencyMonths({
        paymentDates: ['2020-12-01', '2021-06-01', '2021-12-01']
      })
    ).toBe(6)
  })

  it('omits annualCouponRatePct when coupon schedule has no defined rate', () => {
    const bmap = buildMarketAutofillPatch({
      family: 'bmap',
      series: { issue: '2017-10-03', mat: '2028-03-22' },
      quote: { d: '2026-11-02', ask: 101.7, bid: 101.5, ay: null, by: null },
      coupons: { cols: ['from', 'to', 'rate'], rows: [['2027-01-01', null, null]] },
      current: { purchaseDate: '2026-04-01' }
    })
    expect(bmap.fields.annualCouponRatePct).toBeUndefined()
    expect(bmap.fields.couponSchedule).toEqual([
      { from: '2017-10-03', to: '2026-12-31', rate: null },
      { from: '2027-01-01', to: null, rate: null }
    ])
    expect(bmap.fields.maturityDate).toBe('2028-03-22')
    expect(bmap.fields.firstCouponDate).toBe('2017-12-22')
  })

  it('FixMÁP: offering calendar is issue∪paymentDates; sale-window coupon from is not a From; single rate overlays all periods', () => {
    // A300725Q25 / 2030/Q3 shape: retailInterest band == sale window, not accrual start.
    const coupons = {
      cols: ['from', 'to', 'rate'],
      rows: [['2025-07-01', '2025-09-30', 6.5]]
    }
    const offering = {
      paymentDates: [
        '2025-10-25',
        '2026-01-25',
        '2026-04-25',
        '2026-07-25',
        '2026-10-25',
        '2027-01-25',
        '2027-04-25',
        '2027-07-25',
        '2027-10-25',
        '2028-01-25',
        '2028-04-25',
        '2028-07-25',
        '2028-10-25',
        '2029-01-25',
        '2029-04-25',
        '2029-07-25',
        '2029-10-25',
        '2030-01-25',
        '2030-04-25',
        '2030-07-25'
      ],
      saleWindow: { from: '2025-07-01', to: '2025-09-30' }
    }
    const merged = mergeCouponScheduleWithOfferingPayments({
      coupons,
      offering,
      issueDate: '2025-07-02'
    })
    expect(merged.missingPaymentCalendar).toBe(false)
    const froms = merged.schedule?.map((r) => r.from) || []
    expect(froms[0]).toBe('2025-07-02')
    expect(froms).not.toContain('2025-07-01')
    expect(froms).toEqual(['2025-07-02', ...offering.paymentDates])
    expect(merged.schedule?.every((r) => r.rate === 6.5)).toBe(true)

    const fixmap = buildMarketAutofillPatch({
      family: 'fixmap',
      series: {
        issue: '2025-07-02',
        mat: '2030-07-25',
        offered: false,
        saleWindow: { from: '2025-07-01', to: '2025-09-30' }
      },
      quote: { d: '2026-11-02', ask: null, bid: 99 },
      coupons,
      offering,
      current: { purchaseDate: '2026-11-02' }
    })
    expect(fixmap.fields.couponSchedule?.map((r) => r.from)).toEqual([
      '2025-07-02',
      ...offering.paymentDates
    ])
    expect(fixmap.fields.couponSchedule?.every((r) => r.rate === 6.5)).toBe(true)
    expect(fixmap.fields.annualCouponRatePct).toBe(6.5)
    expect(fixmap.fields.firstCouponDate).toBe('2025-10-25')
  })

  it('merges offering paymentDates into couponSchedule with null rates for unknown periods', () => {
    const coupons = {
      cols: ['from', 'to', 'rate'],
      rows: [
        ['2025-03-24', '2026-03-23', 3.5],
        ['2026-03-24', '2027-03-23', 4.5]
      ]
    }
    const offering = {
      paymentDates: [
        '2022-03-24',
        '2023-03-24',
        '2024-03-24',
        '2025-03-24',
        '2026-03-24',
        '2027-03-24'
      ]
    }
    const merged = mergeCouponScheduleWithOfferingPayments({
      coupons,
      offering,
      issueDate: '2022-01-21'
    })
    expect(merged.missingPaymentCalendar).toBe(false)
    expect(merged.schedule?.map((r) => r.from)).toEqual([
      '2022-01-21',
      '2022-03-24',
      '2023-03-24',
      '2024-03-24',
      '2025-03-24',
      '2026-03-24',
      '2027-03-24'
    ])
    expect(merged.schedule?.find((r) => r.from === '2025-03-24')?.rate).toBe(3.5)
    expect(merged.schedule?.find((r) => r.from === '2026-03-24')?.rate).toBe(4.5)
    expect(merged.schedule?.find((r) => r.from === '2027-03-24')?.rate).toBeNull()

    const pmap = buildMarketAutofillPatch({
      family: 'pmap',
      series: { issue: '2022-01-21', mat: '2027-03-24', offered: true },
      quote: { d: '2026-11-02', ask: 100.25, bid: 100.12 },
      coupons,
      offering,
      current: { purchaseDate: '2026-06-01' }
    })
    expect(pmap.fields.couponSchedule).toHaveLength(7)
    expect(pmap.softHints).not.toContain(
      'Full coupon calendar unavailable — offering payment dates missing.'
    )
    expect(pmap.softHints).toContain(
      'Later period rates publish after inflation / index reset.'
    )
  })

  it('overlays MÁPP PDF-shaped closed bands onto offering payment Froms', () => {
    const coupons = {
      cols: ['from', 'to', 'rate'],
      rows: [
        ['2026-10-02', '2027-11-26', 5],
        ['2027-11-27', '2028-11-26', 5.25],
        ['2028-11-27', '2029-11-26', 5.5],
        ['2029-11-27', '2030-11-26', 5.75],
        ['2030-11-27', '2031-11-26', 6]
      ]
    }
    const offering = {
      paymentDates: [
        '2027-11-27',
        '2028-11-27',
        '2029-11-27',
        '2030-11-27',
        '2031-11-27'
      ]
    }
    const merged = mergeCouponScheduleWithOfferingPayments({
      coupons,
      offering,
      issueDate: '2026-10-02',
      family: 'mapp'
    })
    expect(merged.schedule?.find((r) => r.from === '2026-10-02')?.rate).toBe(5)
    expect(merged.schedule?.find((r) => r.from === '2027-11-27')?.rate).toBe(5.25)
    expect(merged.schedule?.find((r) => r.from === '2030-11-27')?.rate).toBe(6)
    expect(merged.schedule?.find((r) => r.from === '2031-11-27')?.rate).toBeNull()

    const mapp = buildMarketAutofillPatch({
      family: 'mapp',
      series: { issue: '2026-10-02', mat: '2031-11-27', offered: true },
      quote: { d: '2026-12-04', ask: 100, bid: 99.9 },
      coupons,
      offering,
      current: { purchaseDate: '2026-12-04' }
    })
    expect(mapp.fields.annualCouponRatePct).toBe(5)
    expect(mapp.fields.couponSchedule?.find((r) => r.from === '2026-10-02')?.rate).toBe(5)
    expect(mapp.fields.couponSchedule?.find((r) => r.from === '2027-11-27')?.rate).toBe(5.25)
  })

  it('does not open-end a single PMÁP band across future reset years (2036/I1 shape)', () => {
    const coupons = {
      cols: ['from', 'to', 'rate'],
      rows: [['2026-07-20', '2027-02-20', 4.5]]
    }
    const offering = {
      paymentDates: [
        '2027-02-21',
        '2028-02-21',
        '2029-02-21',
        '2030-02-21',
        '2031-02-21',
        '2032-02-21',
        '2033-02-21',
        '2034-02-21',
        '2035-02-21',
        '2036-02-21'
      ]
    }
    const merged = mergeCouponScheduleWithOfferingPayments({
      coupons,
      offering,
      issueDate: '2026-07-20',
      family: 'pmap'
    })
    expect(merged.schedule?.find((r) => r.from === '2026-07-20')?.rate).toBe(4.5)
    expect(merged.schedule?.find((r) => r.from === '2027-02-21')?.rate).toBeNull()
    expect(merged.schedule?.find((r) => r.from === '2036-02-21')?.rate).toBeNull()

    const pmap = buildMarketAutofillPatch({
      family: 'pmap',
      series: { issue: '2026-07-20', mat: '2036-02-21', offered: true },
      quote: { d: '2026-12-04', ask: 100.1, bid: 100 },
      coupons,
      offering,
      current: { purchaseDate: '2026-12-04' }
    })
    expect(pmap.fields.annualCouponRatePct).toBe(4.5)
    expect(pmap.fields.couponSchedule?.find((r) => r.from === '2026-07-20')?.rate).toBe(4.5)
    expect(
      pmap.fields.couponSchedule?.filter((r) => r.from !== '2026-07-20').every((r) => r.rate == null)
    ).toBe(true)
    expect(pmap.softHints).toContain(
      'Later period rates publish after inflation / index reset.'
    )

    // BMÁP shares reset semantics — same closed-window overlay.
    const bmapMerged = mergeCouponScheduleWithOfferingPayments({
      coupons,
      offering,
      issueDate: '2026-07-20',
      family: 'bmap'
    })
    expect(bmapMerged.schedule?.find((r) => r.from === '2026-07-20')?.rate).toBe(4.5)
    expect(bmapMerged.schedule?.find((r) => r.from === '2027-02-21')?.rate).toBeNull()

    // Non-reset families still open-end a single band (even when editor semantics are stepped).
    const fixmapMerged = mergeCouponScheduleWithOfferingPayments({
      coupons,
      offering,
      issueDate: '2026-07-20',
      family: 'fixmap'
    })
    expect(fixmapMerged.schedule?.every((r) => r.rate === 4.5)).toBe(true)
  })

  it('clamps multi-year coupon bands so inserted paymentDates never overlap', () => {
    const coupons = {
      cols: ['from', 'to', 'rate'],
      rows: [
        ['2022-03-24', '2025-03-23', 3.5],
        ['2025-03-24', '2027-03-23', 4.5]
      ]
    }
    const offering = {
      paymentDates: [
        '2022-03-24',
        '2023-03-24',
        '2024-03-24',
        '2025-03-24',
        '2026-03-24',
        '2027-03-24'
      ]
    }
    const merged = mergeCouponScheduleWithOfferingPayments({
      coupons,
      offering,
      issueDate: '2022-01-21'
    })
    expect(merged.schedule).toBeTruthy()
    const schedule = merged.schedule!
    expect(schedule.find((r) => r.from === '2022-03-24')?.to).toBe('2023-03-23')
    expect(schedule.find((r) => r.from === '2025-03-24')?.to).toBe('2026-03-23')
    expect(schedule.find((r) => r.from === '2026-03-24')?.rate).toBe(4.5)
    for (let i = 0; i < schedule.length - 1; i += 1) {
      const cur = schedule[i]!
      const next = schedule[i + 1]!
      if (cur.to != null) {
        expect(cur.to < next.from).toBe(true)
      }
    }
  })

  it('ktv FIX uses modal coupon rate for ga and shows PDF stub bands', () => {
    const coupons = {
      cols: ['from', 'to', 'rate'],
      rows: [
        ['2026-02-18', '2026-09-22', 3.72],
        ['2026-09-23', '2027-09-22', 3.72],
        ['2027-09-23', '2028-09-22', 6.25],
        ['2028-09-23', null, 6.25]
      ]
    }
    expect(pickModalCouponRatePct(coupons)).toBe(6.25)
    const ktv = buildMarketAutofillPatch({
      family: 'ktv',
      series: { issue: '2026-02-18', mat: '2037-09-23', iType: 'FIX' },
      quote: { d: '2026-11-02', ask: 100.0, bid: 99.5 },
      coupons,
      offering: {
        paymentDates: ['2026-09-23', '2027-09-23', '2028-09-23', '2029-09-23']
      },
      current: { purchaseDate: '2026-02-18' }
    })
    expect(ktv.fields.annualCouponRatePct).toBe(6.25)
    expect(ktv.fields.purchasePricePct).toBe(100.0)
    expect(ktv.fields.couponSchedule?.map((r) => r.from)).toEqual([
      '2026-02-18',
      '2026-09-23',
      '2027-09-23',
      '2028-09-23',
      '2029-09-23'
    ])
    expect(ktv.fields.couponSchedule?.find((r) => r.from === '2029-09-23')?.rate).toBeNull()
  })

  it('ktv FLOAT keeps null schedule rates when BUBOR refs are absent', () => {
    const ktv = buildMarketAutofillPatch({
      family: 'ktv',
      series: { issue: '2026-01-14', mat: '2036-11-26', iType: 'FLOAT' },
      quote: { d: '2026-11-02', ask: 100.0, bid: 99.5 },
      coupons: null,
      offering: {
        paymentDates: ['2026-02-26', '2026-05-26', '2026-08-26', '2026-11-26']
      },
      current: { purchaseDate: '2026-04-01' }
    })
    expect(ktv.fields.couponSchedule?.map((r) => r.from)).toEqual([
      '2026-01-14',
      '2026-02-26',
      '2026-05-26',
      '2026-08-26',
      '2026-11-26'
    ])
    expect(ktv.fields.couponSchedule?.every((r) => r.rate == null)).toBe(true)
    expect(ktv.fields.annualCouponRatePct).toBeUndefined()
    expect(ktv.fields.purchasePricePct).toBe(100.0)
  })

  it('ktv autofills purchasePricePct from ask only and soft-hints when ask missing (ADR 0057)', () => {
    const withAsk = buildMarketAutofillPatch({
      family: 'ktv',
      series: { issue: '2020-01-15', mat: '2027-04-22', iType: 'FLOAT' },
      quote: { d: '2026-11-23', ask: 100.93, bid: 99.998, ai: 0.4889 },
      coupons: null,
      offering: null,
      current: { purchaseDate: '2026-11-23' }
    })
    expect(withAsk.fields.purchasePricePct).toBe(100.93)
    expect(withAsk.sourced).toContain('purchasePricePct')
    expect(
      withAsk.softHints.some((h) => h.includes('Clean purchase price unavailable'))
    ).toBe(false)

    const bidOnly = buildMarketAutofillPatch({
      family: 'ktv',
      series: { issue: '2020-01-15', mat: '2027-04-22', iType: 'FLOAT' },
      quote: { d: '2026-11-23', ask: null, bid: 99.998, ai: 0.4889 },
      coupons: null,
      offering: null,
      current: { purchaseDate: '2026-11-23' }
    })
    expect(bidOnly.fields.purchasePricePct).toBeUndefined()
    expect(bidOnly.sourced).not.toContain('purchasePricePct')
    expect(
      bidOnly.softHints.some((h) => h.includes('Clean purchase price unavailable'))
    ).toBe(true)
  })

  it('resolves FLOAT ktv annualCouponRatePct from BUBOR + VIBER when coupons absent (ADR 0047/0049)', () => {
    const bubor = {
      series: {
        '3M': {
          rows: [
            ['2026-08-19', 5.54],
            ['2026-10-19', 5.5]
          ]
        }
      }
    }
    const settlementCalendar = {
      years: [
        {
          year: 2026,
          closed: ['2026-08-20', '2026-08-21', '2026-10-23'],
          open: ['2026-08-08']
        }
      ]
    }
    const float2027 = buildMarketAutofillPatch({
      family: 'ktv',
      series: {
        id: 'A270422B20',
        name: '2027/B',
        issue: '2020-01-15',
        mat: '2027-04-22',
        iType: 'FLOAT',
        ref: 'BUBOR 3M',
        periodMonths: 3
      },
      quote: { d: '2026-11-02', ask: 100.1, bid: 99.8, ay: null, by: null, ai: 0.4 },
      coupons: null,
      offering: {
        paymentDates: [
          '2026-04-22',
          '2026-07-22',
          '2026-10-22',
          '2027-01-22',
          '2027-04-22'
        ]
      },
      bubor,
      settlementCalendar,
      current: { purchaseDate: '2026-11-02' }
    })
    expect(float2027.fields.annualCouponRatePct).toBe(5.5)
    expect(float2027.fields.dayCountConvention).toBe('ACT/360')
    expect(float2027.fields.periodMonths).toBe(3)
    expect(float2027.softHints).toEqual([])
    // Period-turn Froms on/before purchase get resolved Rate %; future stay null.
    const schedule = float2027.fields.couponSchedule
    expect(schedule?.find((r) => r.from === '2026-10-22')?.rate).toBe(5.5)
    expect(schedule?.find((r) => r.from === '2027-01-22')?.rate).toBeNull()
    expect(schedule?.find((r) => r.from === '2027-04-22')?.rate).toBeNull()

    const missingBubor = buildMarketAutofillPatch({
      family: 'ktv',
      series: {
        id: 'A270422B20',
        issue: '2020-01-15',
        mat: '2027-04-22',
        iType: 'FLOAT'
      },
      quote: { d: '2026-11-02' },
      bubor: null,
      settlementCalendar,
      current: { purchaseDate: '2026-11-02' }
    })
    expect(missingBubor.fields.annualCouponRatePct).toBeUndefined()
    expect(missingBubor.softHints?.some((h) => /BUBOR refs missing/i.test(h))).toBe(true)
    expect(
      missingBubor.softHints?.some((h) => /Clean purchase price unavailable/i.test(h))
    ).toBe(true)

    const missingCalendar = buildMarketAutofillPatch({
      family: 'ktv',
      series: {
        id: 'A270422B20',
        issue: '2020-01-15',
        mat: '2027-04-22',
        iType: 'FLOAT'
      },
      quote: { d: '2026-11-02' },
      bubor,
      settlementCalendar: null,
      current: { purchaseDate: '2026-11-02' }
    })
    expect(
      missingCalendar.softHints?.some((h) => /settlement calendar missing/i.test(h))
    ).toBe(true)
  })

  it('FLOAT prefers cashflow-derived coupons and only BUBOR-fills null Rate % (ADR 0049/0050)', () => {
    const bubor = {
      series: {
        '3M': {
          rows: [
            ['2026-08-19', 5.54],
            ['2026-10-19', 9.99]
          ]
        }
      }
    }
    const settlementCalendar = {
      years: [
        {
          year: 2026,
          closed: ['2026-08-20', '2026-08-21', '2026-10-23'],
          open: ['2026-08-08']
        }
      ]
    }
    const cashflow = {
      schemaVersion: 2,
      id: 'A270422B20',
      family: 'ktv',
      source: { query: 'getCashflow' },
      cols: ['date', 'principal', 'interest', 'interestPayed', 'isInterest', 'isPrincipal'],
      rows: [
        ['2020-01-15', -10000, null, null, false, true],
        ['2020-04-22', null, 0.16, 4, true, false],
        ['2026-10-22', null, 5.65, 144, true, false],
        ['2027-01-22', null, 5.5, 141, true, false],
        ['2027-04-22', 10000, null, null, true, true]
      ]
    }
    // Interest-filtered (excludes issue-only principal 2020-01-15) — matches tip upsert.
    expect(paymentDatesFromCashflow(cashflow)).toEqual([
      '2020-04-22',
      '2026-10-22',
      '2027-01-22',
      '2027-04-22'
    ])
    expect(pickFirstCashflowInterestPaymentDate(cashflow)).toBe('2020-04-22')
    expect(akkCashflowInterestByPaymentIsoFromFile(cashflow)?.['2027-01-22']).toEqual({
      interestPayed: 141,
      interest: 5.5
    })

    const couponsFromCashflow = {
      cols: ['from', 'to', 'rate'],
      // Exclusive ends (payment − 1) — no shared day with the next From.
      rows: [
        ['2020-01-15', '2020-04-21', 0.16],
        ['2020-04-22', '2026-10-21', 5.65],
        ['2026-10-22', '2027-01-21', 5.5],
        ['2027-01-22', '2027-04-21', 5.4]
      ]
    }
    const offeringWithInventedTurn = {
      paymentDates: ['2020-01-22', '2020-04-22', '2026-10-22', '2027-01-22', '2027-04-22']
    }
    const patch = buildMarketAutofillPatch({
      family: 'ktv',
      series: {
        id: 'A270422B20',
        issue: '2020-01-15',
        mat: '2027-04-22',
        iType: 'FLOAT',
        face: 10000
      },
      quote: { d: '2026-11-02', ask: 100.1, bid: 99.8 },
      coupons: couponsFromCashflow,
      cashflow,
      offering: offeringWithInventedTurn,
      bubor,
      settlementCalendar,
      current: { purchaseDate: '2026-11-02' }
    })
    // Published covering coupon rate wins over BUBOR (9.99).
    expect(patch.fields.annualCouponRatePct).toBe(5.5)
    expect(patch.fields.face).toBe(10000)
    expect(patch.fields.akkCashflowInterestByPaymentIso?.['2027-01-22']?.interestPayed).toBe(141)
    // Cashflow table wins over offering — invented 2020-01-22 must not appear.
    expect(patch.fields.couponSchedule?.map((r) => r.from)).toEqual([
      '2020-01-15',
      '2020-04-22',
      '2026-10-22',
      '2027-01-22',
      '2027-04-22'
    ])
    expect(patch.fields.couponSchedule?.some((r) => r.from === '2020-01-22')).toBe(false)
    expect(patch.fields.firstCouponDate).toBe('2020-04-22')
    expect(patch.fields.couponSchedule?.find((r) => r.from === '2020-01-15')?.rate).toBe(0.16)
    expect(patch.fields.couponSchedule?.find((r) => r.from === '2026-10-22')?.rate).toBe(5.5)
    // Future From with a published cashflow rate must not be wiped to null.
    expect(patch.fields.couponSchedule?.find((r) => r.from === '2027-01-22')?.rate).toBe(5.4)
    expect(patch.softHints).toEqual([])
  })

  it('period-turn purchase prefers cashflow coupon rate over prior band (ADR 0049)', () => {
    const coupons = {
      cols: ['from', 'to', 'rate'],
      rows: [
        ['2020-01-15', '2026-10-21', 5.65],
        ['2026-10-22', '2027-01-21', 5.5]
      ]
    }
    const onTurn = buildMarketAutofillPatch({
      family: 'ktv',
      series: {
        id: 'A270422B20',
        issue: '2020-01-15',
        mat: '2027-04-22',
        iType: 'FLOAT'
      },
      quote: { d: '2026-10-22' },
      coupons,
      current: { purchaseDate: '2026-10-22' }
    })
    expect(onTurn.fields.annualCouponRatePct).toBe(5.5)
  })

  it('does not invent FLOAT rates from coupons for FIX ktv without coupons', () => {
    const fix = buildMarketAutofillPatch({
      family: 'ktv',
      series: {
        id: 'A370923A25',
        issue: '2026-02-18',
        mat: '2037-09-23',
        iType: 'FIX'
      },
      quote: { d: '2026-11-02', ai: 1.2 },
      coupons: null,
      current: { purchaseDate: '2026-11-02' }
    })
    expect(fix.fields.annualCouponRatePct).toBeUndefined()
  })

  it('picks coupon rate for a purchase date', () => {
    expect(
      pickCouponRatePct(
        {
          rows: [
            ['2025-01-01', '2025-12-31', 3],
            ['2026-01-01', '2026-12-31', 4.5]
          ]
        },
        '2026-06-01'
      )
    ).toBe(4.5)
  })

  it('documents protected amount / purchase-settlement fields', () => {
    expect(MARKET_AUTOFILL_PROTECTED_FIELDS).toEqual([
      'principal',
      'faceValue',
      'purchaseDate',
      'settlementDate'
    ])
  })

  it('lists marketable fields missing from a new patch so series switches can clear stale rates', () => {
    expect(
      marketableFieldsMissingFromPatch('bmap', ['issueDate', 'firstCouponDate'])
    ).toEqual(['annualCouponRatePct', 'maturityDate', 'couponSchedule', 'dayCountConvention'])
    expect(
      marketableFieldsMissingFromPatch('dkj', [
        'maturityDate',
        'termMonths',
        'purchasePricePct',
        'remainingDays'
      ])
    ).toEqual([])
    expect(marketableFieldsMissingFromPatch('pmap', [])).toEqual([
      'annualCouponRatePct',
      'maturityDate',
      'issueDate',
      'firstCouponDate',
      'couponSchedule',
      'dayCountConvention'
    ])
    expect(marketableFieldsMissingFromPatch('fixmap', [])).toEqual([
      'annualCouponRatePct',
      'maturityDate',
      'issueDate',
      'firstCouponDate',
      'couponSchedule',
      'dayCountConvention'
    ])
    expect(marketableFieldsMissingFromPatch('mapp', [])).toEqual([
      'annualCouponRatePct',
      'maturityDate',
      'issueDate',
      'firstCouponDate',
      'couponSchedule',
      'dayCountConvention',
      'couponFrequencyMonths'
    ])
    expect(marketableFieldsMissingFromPatch('baba', [])).toEqual([
      'annualCouponRatePct',
      'maturityDate',
      'issueDate',
      'firstCouponDate',
      'couponSchedule',
      'dayCountConvention'
    ])
    expect(
      marketableFieldsMissingFromPatch('pmap', [
        'annualCouponRatePct',
        'maturityDate',
        'issueDate',
        'firstCouponDate',
        'couponSchedule',
        'dayCountConvention'
      ])
    ).toEqual([])
  })

  it('overwrites rates on series switch and leaves missing coupon fields out of the patch', () => {
    const withYield = buildMarketAutofillPatch({
      family: 'bmap',
      series: { issue: '2017-10-03', mat: '2028-03-22' },
      quote: { d: '2026-11-02', ask: 101.7, bid: 101.5, ay: 5.1, by: 5.2 },
      coupons: { rows: [['2017-10-03', null, 5.47]] },
      current: { purchaseDate: '2026-04-01' }
    })
    expect(withYield.fields.annualCouponRatePct).toBe(5.47)
    expect(withYield.fields.maturityDate).toBe('2028-03-22')
    expect(withYield.fields.couponSchedule).toEqual([
      { from: '2017-10-03', to: null, rate: 5.47 }
    ])

    const withoutYield = buildMarketAutofillPatch({
      family: 'bmap',
      series: { issue: '2018-01-01', mat: '2029-03-22' },
      quote: { d: '2026-11-02', ask: 100, bid: 99.9, ay: null, by: null },
      coupons: null,
      current: {
        annualCouponRatePct: '5.1',
        maturityDate: '2028-03-22',
        issueDate: '2017-10-03',
        firstCouponDate: '2017-12-22'
      }
    })
    expect(withoutYield.fields).not.toHaveProperty('annualCouponRatePct')
    expect(withoutYield.fields).not.toHaveProperty('couponSchedule')
    expect(withoutYield.fields.maturityDate).toBe('2029-03-22')
    expect(marketableFieldsMissingFromPatch('bmap', withoutYield.sourced)).toEqual(
      expect.arrayContaining(['annualCouponRatePct', 'couponSchedule'])
    )
  })
})
