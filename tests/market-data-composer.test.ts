import { describe, expect, it } from 'vitest'
import { readFileSync } from 'fs'
import { resolve } from 'path'
import {
  browserTodayIso,
  ensureDefaultPurchaseDateValue,
  familyHasPrintedFormedSeries,
  filterSeriesForPrintedFormedPreference,
  isPrintedFormedSeries,
  isPrintedFormedSeriesName,
  resolveSeriesSelectValue
} from '../public/controller/market-data-composer.js'

describe('market-data-composer helpers', () => {
  it('forces Manual entry when requestedId is empty string (edit / product-change)', () => {
    const available = ['D261223', 'D261125']
    expect(resolveSeriesSelectValue('', 'D261223', available)).toBe('')
    expect(resolveSeriesSelectValue(null, 'D261223', available)).toBe('')
  })

  it('keeps the current selection when requestedId is omitted', () => {
    const available = ['D261223', 'D261125']
    expect(resolveSeriesSelectValue(undefined, 'D261223', available)).toBe('D261223')
    expect(resolveSeriesSelectValue(undefined, 'GONE', available)).toBe('')
  })

  it('selects an explicit series id when still available', () => {
    expect(resolveSeriesSelectValue('D261125', 'D261223', ['D261223', 'D261125'])).toBe(
      'D261125'
    )
    expect(resolveSeriesSelectValue('MISSING', 'D261223', ['D261223'])).toBe('')
  })

  it('defaults empty purchase-date inputs to browser-local today', () => {
    const today = browserTodayIso(new Date('2026-11-01T15:30:00'))
    expect(today).toBe('2026-11-01')

    const empty = { value: '' }
    expect(ensureDefaultPurchaseDateValue(empty, '2026-11-01')).toBe(true)
    expect(empty.value).toBe('2026-11-01')

    const filled = { value: '2026-06-15' }
    expect(ensureDefaultPurchaseDateValue(filled, '2026-11-01')).toBe(false)
    expect(filled.value).toBe('2026-06-15')
  })

  it('classifies printed formed (nyomdai) names and dematerialized /M names', () => {
    expect(isPrintedFormedSeriesName('N2026/46')).toBe(true)
    expect(isPrintedFormedSeriesName('K2024/23')).toBe(true)
    expect(isPrintedFormedSeriesName('n2027/01')).toBe(true)
    expect(isPrintedFormedSeriesName('2031/M6')).toBe(false)
    expect(isPrintedFormedSeriesName('N2029/M1')).toBe(false)
    expect(isPrintedFormedSeriesName('D261223')).toBe(false)
    expect(isPrintedFormedSeriesName('')).toBe(false)

    expect(isPrintedFormedSeries({ name: 'N2026/46', id: 'N261115' })).toBe(true)
    expect(isPrintedFormedSeries({ name: '2031/M6', id: 'A311127M26' })).toBe(false)
    expect(isPrintedFormedSeries({ name: 'N2029/M1', id: 'A290627M24' })).toBe(false)
    // Name wins over id-shaped longName.
    expect(isPrintedFormedSeries({ name: '2031/M6', id: 'N261115' })).toBe(false)
    // Id fallback only when name missing.
    expect(isPrintedFormedSeries({ id: 'N261115' })).toBe(true)
    expect(isPrintedFormedSeries({ id: 'K240123' })).toBe(true)
    expect(isPrintedFormedSeries({ id: 'D261223' })).toBe(false)
    expect(isPrintedFormedSeries(null)).toBe(false)
  })

  it('detects printed formed presence and filters those rows when hide is on', () => {
    const mix = [
      { id: 'N261115', name: 'N2026/46' },
      { id: 'A311127M26', name: '2031/M6' },
      { id: 'K240123', name: 'K2024/23' },
      { id: 'A290627M24', name: 'N2029/M1' }
    ]
    expect(familyHasPrintedFormedSeries(mix)).toBe(true)
    expect(familyHasPrintedFormedSeries([{ id: 'A311127M26', name: '2031/M6' }])).toBe(false)
    expect(familyHasPrintedFormedSeries([])).toBe(false)
    expect(familyHasPrintedFormedSeries(null)).toBe(false)

    expect(filterSeriesForPrintedFormedPreference(mix, { hidePrintedFormed: true }).map((s) => s.id)).toEqual([
      'A311127M26',
      'A290627M24'
    ])
    expect(filterSeriesForPrintedFormedPreference(mix, { hidePrintedFormed: false }).map((s) => s.id)).toEqual([
      'N261115',
      'A311127M26',
      'K240123',
      'A290627M24'
    ])
    expect(filterSeriesForPrintedFormedPreference(mix).map((s) => s.id)).toEqual([
      'A311127M26',
      'A290627M24'
    ])
  })
})

describe('commercial investment UI markup contracts', () => {
  const indexHtml = readFileSync(resolve(process.cwd(), 'public/index.html'), 'utf8')
  const appController = readFileSync(resolve(process.cwd(), 'public/app-controller.js'), 'utf8')
  const commercialHost = readFileSync(
    resolve(process.cwd(), 'public/controller/commercial-investment-composer-host.js'),
    'utf8'
  )
  const commercialMarketPanel = readFileSync(
    resolve(process.cwd(), 'public/controller/commercial-investment-market-panel.js'),
    'utf8'
  )
  const commercialUi = `${commercialHost}\n${commercialMarketPanel}`
  const commercialFamilyRegistry = readFileSync(
    resolve(process.cwd(), 'public/controller/commercial-investment-family-registry.js'),
    'utf8'
  )
  const commercialCouponProfile = readFileSync(
    resolve(process.cwd(), 'public/controller/commercial-investment-coupon-profile.js'),
    'utf8'
  )

  it('does not render catalog readiness / migration-status copy', () => {
    expect(indexHtml).not.toContain('commercial-investment-readiness-hint')
    expect(indexHtml).not.toMatch(/Readiness:\s*fully-spec-backed/)
    expect(appController).not.toContain('resolveCommercialInvestmentReadinessHint')
    expect(commercialUi).not.toContain('resolveCommercialInvestmentReadinessHint')
  })

  it('removes quote settle date and update-from-latest controls', () => {
    expect(indexHtml).not.toContain('commercial-investment-settle-date')
    expect(indexHtml).not.toContain('Update from latest quote')
    expect(appController).not.toContain('familyUsesQuoteSettleControls')
    expect(appController).not.toContain('commercialInvestmentSettleDateInput')
    expect(appController).not.toContain('commercialInvestmentUpdateQuoteButton')
    expect(commercialUi).not.toContain('familyUsesQuoteSettleControls')
    expect(commercialUi).not.toContain('commercialInvestmentSettleDateInput')
    expect(commercialUi).not.toContain('commercialInvestmentUpdateQuoteButton')
  })

  it('uses fixed product field rows for amount, rates, and dates', () => {
    expect(indexHtml).toContain('id="investment-dkj-wrap"')
    expect(indexHtml).toMatch(
      /id="dkj-face-value-wrap"[\s\S]*?id="dkj-settlement-date-wrap"[\s\S]*?id="dkj-purchase-price-pct-wrap"[\s\S]*?id="dkj-term-months-wrap"[\s\S]*?id="dkj-maturity-date-wrap"[\s\S]*?id="dkj-remaining-days-wrap"/
    )
    expect(indexHtml).toMatch(
      /id="pmap-principal-wrap"[\s\S]*?id="pmap-purchase-date-wrap"[\s\S]*?id="pmap-issue-date-wrap"[\s\S]*?id="pmap-maturity-date-wrap"[\s\S]*?id="pmap-coupon-schedule-editor"/
    )
    expect(indexHtml).toMatch(
      /id="fixmap-principal-wrap"[\s\S]*?id="fixmap-purchase-date-wrap"[\s\S]*?id="fixmap-issue-date-wrap"[\s\S]*?id="fixmap-maturity-date-wrap"[\s\S]*?id="fixmap-coupon-schedule-editor"/
    )
    expect(indexHtml).toMatch(
      /id="ktv-principal-wrap"[\s\S]*?id="ktv-purchase-date-wrap"[\s\S]*?id="ktv-issue-date-wrap"[\s\S]*?id="ktv-maturity-date-wrap"[\s\S]*?id="ktv-coupon-schedule-editor"/
    )
    expect(indexHtml).toMatch(
      /id="mapp-principal-wrap"[\s\S]*?id="mapp-purchase-date-wrap"[\s\S]*?id="mapp-issue-date-wrap"[\s\S]*?id="mapp-maturity-date-wrap"[\s\S]*?id="mapp-coupon-schedule-editor"/
    )
    expect(indexHtml).toMatch(
      /id="bmap-principal-wrap"[\s\S]*?id="bmap-purchase-date-wrap"[\s\S]*?id="bmap-issue-date-wrap"[\s\S]*?id="bmap-maturity-date-wrap"[\s\S]*?id="bmap-coupon-schedule-editor"/
    )
    expect(indexHtml).not.toContain('id="pmap-annual-coupon-rate-pct-wrap"')
    expect(indexHtml).not.toContain('id="pmap-first-coupon-date-wrap"')
    expect(indexHtml).toContain('id="pmap-annual-coupon-rate-pct"')
    expect(indexHtml).toContain('id="pmap-first-coupon-date"')
    expect(indexHtml).toContain('coupon-schedule-editor')
  })

  it('clears market series selection at the start of commercial investment edit', () => {
    expect(commercialHost).toMatch(/function startEdit/)
    const start = commercialHost.indexOf('function startEdit')
    const nextFn = commercialHost.indexOf('\n  function ', start + 1)
    const editFn = commercialHost.slice(start, nextFn === -1 ? undefined : nextFn)
    expect(editFn).toContain('marketPanel.clearSelection()')
    expect(editFn.indexOf('marketPanel.clearSelection()')).toBeLessThan(
      editFn.indexOf('applyCommercialInvestmentProductUi')
    )
  })

  it('defaults coupon-bearing purchase dates via ensureDefaultPurchaseDate + registry profile', () => {
    expect(commercialHost).toContain("entry.composerProfile === 'coupon-bearing'")
    expect(commercialHost).toContain('marketPanel.ensureDefaultPurchaseDate')
    expect(commercialHost).toContain('marketPanel.commercialPurchaseOrSettlementInput(code)')
    expect(commercialFamilyRegistry).toContain("composerProfile: 'coupon-bearing'")
    expect(commercialFamilyRegistry).toContain('buildCouponBearingPurchaseOrSettlementSelector')
    expect(commercialFamilyRegistry).toContain("productCode: 'pmap'")
    expect(commercialFamilyRegistry).toContain("productCode: 'bmap'")
    expect(commercialFamilyRegistry).toContain("productCode: 'fixmap'")
    expect(commercialFamilyRegistry).toContain("productCode: 'mapp'")
    expect(commercialFamilyRegistry).toContain("productCode: 'ktv'")
  })

  it('shows a data-driven printed formed filter under Treasury product', () => {
    expect(indexHtml).toContain('id="commercial-investment-printed-formed-filter-row"')
    expect(indexHtml).toContain('id="commercial-investment-hide-printed-formed"')
    expect(indexHtml).toContain('Hide printed formed series')
    expect(indexHtml).toMatch(
      /id="commercial-investment-product"[\s\S]*?id="commercial-investment-printed-formed-filter-row"[\s\S]*?id="commercial-investment-market-row"/
    )
    expect(indexHtml).toMatch(
      /id="commercial-investment-hide-printed-formed"[^>]*\schecked/
    )
    expect(indexHtml).not.toContain('Hide paper-form (nyomdai) series')
    expect(commercialMarketPanel).toContain('familyHasPrintedFormedSeries')
    expect(commercialMarketPanel).toContain('filterSeriesForPrintedFormedPreference')
    expect(commercialMarketPanel).toContain('setPrintedFormedFilterRowVisible')
    expect(commercialMarketPanel).toContain('handlePrintedFormedFilterChange')
    expect(commercialMarketPanel).toContain('readHidePrintedFormedPreference')
    expect(commercialUi).not.toContain('hideNyomdai')
    expect(commercialUi).not.toContain('NyomdaiFilter')
    expect(indexHtml).not.toContain('hide-nyomdai')
    expect(indexHtml).not.toContain('nyomdai-filter')
  })

  it('wires series + purchase/settlement autofill, stale clear, and apply-token guard', () => {
    expect(commercialMarketPanel).toContain('formatSeriesOptionLabel')
    expect(commercialMarketPanel).toContain('budapestTodayIso')
    expect(commercialMarketPanel).toContain('syncCommercialMarketFieldChrome')
    expect(commercialMarketPanel).toContain('clearCommercialMarketSourcedFields')
    expect(commercialMarketPanel).toContain('clearMarketableFieldsMissingFromPatch')
    expect(commercialMarketPanel).toContain('marketableFieldsMissingFromPatch')
    expect(commercialMarketPanel).toContain('bindCommercialPurchaseSettlementAutofill')
    expect(commercialMarketPanel).toContain('resolveQuoteForPurchaseDate')
    expect(commercialMarketPanel).toContain('loadPriceCalendar')
    expect(commercialMarketPanel).toContain('loadOffering')
    expect(commercialMarketPanel).toContain('setCommercialMarketAttribution')
    expect(commercialMarketPanel).toContain('formatPurchaseOutsideSaleWindowHint')
    expect(commercialMarketPanel).toContain('formatQuoteForPurchaseHint')
    expect(commercialMarketPanel).toContain('preferredPurchaseDateForSeries')
    expect(commercialMarketPanel).toContain('summarizeQuoteHistory')
    expect(commercialMarketPanel).toContain('resolveSaleWindow')
    expect(commercialMarketPanel).toContain('formatOfferingAttributionDisclaimer')
    expect(commercialMarketPanel).toContain('offeringsById')
    expect(commercialMarketPanel).toContain('priceCalendar')
    expect(commercialMarketPanel).toContain('clampReason')
    expect(commercialHost).toContain('assertCommercialInvestmentDenomination')
    expect(commercialMarketPanel).toContain('commercialMarketApplyToken')
    expect(commercialUi).toContain('getCommercialInvestmentFamily')
    expect(commercialMarketPanel).toMatch(
      /async function applyCommercialMarketSelection\(\) \{[\s\S]*?const token = \+\+commercialMarketApplyToken/
    )
    expect(commercialUi).not.toContain('decideMarketAutofillAction')
    expect(commercialMarketPanel).toContain('stampCommercialMarketIdentity')
    expect(commercialHost).toContain('restoreMarketSeriesId')
    expect(commercialUi).toContain('marketSeriesId')
    expect(commercialUi).toContain('marketFamily')
    expect(commercialUi).not.toContain('Auto-filled from market data:')
    expect(commercialUi).not.toMatch(/productCode\s*===\s*['"]dkj['"]/)
    expect(commercialUi).not.toMatch(/productCode\s*===\s*['"]pmap['"]/)
    expect(commercialUi).not.toMatch(/productCode\s*===\s*['"]bmap['"]/)
    expect(commercialUi).not.toMatch(/productCode\s*===\s*['"]fixmap['"]/)
    expect(commercialUi).not.toMatch(/productCode\s*===\s*['"]mapp['"]/)
    expect(commercialUi).not.toMatch(/productCode\s*===\s*['"]ktv['"]/)
    expect(commercialHost).toContain('entry.hostWrapId')
    expect(commercialMarketPanel).toContain('entry?.fieldLabelClass')
    expect(commercialMarketPanel).toContain('entry?.marketableRequiredFields')
    expect(commercialUi).not.toContain('MARKET_MARKETABLE_REQUIRED_FIELDS')
    expect(commercialUi).not.toContain('calculateDkjFromSpecInputs')
    expect(commercialUi).not.toContain('.dkj-field-label, .pmap-field-label')
    expect(commercialFamilyRegistry).toContain('buildCouponBearingMarketFieldSelectors')
    expect(commercialFamilyRegistry).toContain('commercial-investment-coupon-profile.js')
    expect(commercialFamilyRegistry).toContain('applyCommercialInvestmentLivePreview')
    expect(commercialFamilyRegistry).toContain('marketableRequiredFields')
    expect(commercialFamilyRegistry).toContain('calculateFromSpecInputs')
    expect(commercialCouponProfile).toContain('annualCouponRatePct: `#${prefix}-annual-coupon-rate-pct`')
    expect(commercialCouponProfile).toContain('maturityDate: `#${prefix}-maturity-date`')
    expect(commercialCouponProfile).toContain(
      'dayCountConvention: `#${prefix}-day-count-convention`'
    )
    expect(commercialCouponProfile).toContain('firstCouponDate: `#${prefix}-first-coupon-date`')
    expect(commercialCouponProfile).toContain('commercial-investment-coupon-schedule-editor.js')
    expect(commercialHost).toContain('ensureAllCouponScheduleEditors')
    expect(commercialMarketPanel).toContain('syncCouponScheduleEditorAfterMarket')
    expect(commercialHost).toContain('setActiveCouponScheduleEditor')
    expect(commercialHost).toContain('normalizeCouponEngineSyncFields')
    expect(commercialUi).not.toContain('bmap-dkj-base-yield-pct')
    expect(commercialUi).not.toContain('pmap-previous-year-inflation-pct')
    expect(indexHtml).toContain('id="commercial-investment-market-attribution"')
    expect(indexHtml).toContain('id="pmap-day-count-convention"')
    expect(indexHtml).toContain('id="fixmap-day-count-convention"')
    expect(indexHtml).toContain('id="ktv-day-count-convention"')
    expect(indexHtml).toContain('id="mapp-day-count-convention"')
    expect(indexHtml).toContain('id="mapp-coupon-frequency-months"')
    expect(indexHtml).toContain('name="couponFrequencyMonths"')
    expect(indexHtml).toContain('id="bmap-day-count-convention"')
    expect(indexHtml).toContain('id="baba-coupon-schedule-editor"')
  })
})
