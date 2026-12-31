import { describe, expect, it, beforeEach, afterEach } from 'vitest'
import { readFileSync, existsSync } from 'fs'
import { resolve } from 'path'
import { readdirSync } from 'fs'
import {
  clearMarketDataSessionCache,
  createMarketDataLoader,
  findNearestQuoteRow,
  findQuoteOnOrBefore,
  findQuoteRowBySettleDate,
  latestQuoteForId,
  lookupPriceCalendarStatus,
  resolveQuoteForPurchaseDate,
  summarizeQuoteHistory
} from '../public/controller/market-data-loader.js'

const FIXTURE_ROOT = resolve(process.cwd(), 'tests/fixtures/market-data/published')

function createFixtureFetch() {
  return async (input: RequestInfo | URL) => {
    const url = String(input)
    const marker = '/data/market/v2/'
    const index = url.indexOf(marker)
    if (index < 0) {
      return new Response('not found', { status: 404 })
    }
    const relative = url.slice(index + marker.length).replace(/^\//, '')
    // fixture root mirrors the v2 tree layout
    const filePath = resolve(FIXTURE_ROOT, relative)
    if (!existsSync(filePath)) {
      return new Response('missing', { status: 404 })
    }
    const body = readFileSync(filePath, 'utf8')
    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    })
  }
}

describe('market-data-loader', () => {
  beforeEach(() => {
    clearMarketDataSessionCache()
  })

  afterEach(() => {
    clearMarketDataSessionCache()
  })

  it('loads manifest → series → latest for a family including past statuses', async () => {
    const loader = createMarketDataLoader({
      baseUrl: '/privfina/',
      fetchImpl: createFixtureFetch()
    })

    const manifest = await loader.loadManifest()
    expect(manifest?.schemaVersion).toBe(2)
    expect(manifest?.families).toEqual(['dkj', 'pmap', 'bmap'])

    const family = await loader.loadFamily('dkj')
    expect(family.available).toBe(true)
    expect(family.asOf).toBe('2026-11-02')
    expect(family.series.map((row) => row.id)).toEqual(['D261125', 'D261223', 'DOLD000'])
    expect(family.series.find((row) => row.id === 'DOLD000')?.status).toBe('matured')
    expect(family.latest?.quotes.D261223.ask).toBe(99.3512)
  })

  it('loads quotes history and finds a settle-date row', async () => {
    const loader = createMarketDataLoader({
      baseUrl: '/privfina/data/market/v2/',
      fetchImpl: createFixtureFetch()
    })

    const quotes = await loader.loadQuotes('dkj', 'D261223')
    expect(quotes?.id).toBe('D261223')
    expect(quotes?.schemaVersion).toBe(2)
    const row = findQuoteRowBySettleDate(quotes, '2026-10-31')
    expect(row).toEqual({
      d: '2026-10-31',
      bid: 99.1,
      ask: 99.2,
      by: 6.1,
      ay: 4.7,
      ai: 0
    })
    expect(latestQuoteForId({ D261223: { d: '2026-11-02', bid: 1, ask: 2, by: null, ay: null, ai: 0 } }, 'D261223')?.ask).toBe(2)
  })

  it('finds on-or-before bid quotes without picking future settle days', async () => {
    const loader = createMarketDataLoader({
      baseUrl: '/privfina/data/market/v2/',
      fetchImpl: createFixtureFetch()
    })
    const quotes = await loader.loadQuotes('dkj', 'D261223')
    const exact = findQuoteOnOrBefore(quotes, '2026-10-31')
    expect(exact?.date).toBe('2026-10-31')
    expect(exact?.quote.bid).toBe(99.1)

    // Gap day: last prior bid, never the later 11-02 row.
    const gap = findQuoteOnOrBefore(quotes, '2026-11-01')
    expect(gap?.date).toBe('2026-10-31')
    expect(gap?.quote.bid).toBe(99.1)

    const beforeHistory = findQuoteOnOrBefore(quotes, '2026-10-30')
    expect(beforeHistory).toBeNull()

    const latest = findQuoteOnOrBefore(quotes, '2026-11-02')
    expect(latest?.date).toBe('2026-11-02')
    expect(latest?.quote.bid).toBe(99.1502)
  })

  it('skips null bids instead of coercing Number(null) === 0', () => {
    const quotes = {
      cols: ['d', 'bid', 'ask', 'by', 'ay', 'ai'],
      rows: [
        ['2026-10-31', 99.1, 99.2, 6.1, 4.7, 0],
        ['2026-11-02', null, 99.3, null, 4.5, 0]
      ]
    }
    const hit = findQuoteOnOrBefore(quotes, '2026-11-02')
    expect(hit?.date).toBe('2026-10-31')
    expect(hit?.quote.bid).toBe(99.1)
  })

  it('finds the nearest quote date and resolves purchase-date clamp', async () => {
    const loader = createMarketDataLoader({
      baseUrl: '/privfina/data/market/v2/',
      fetchImpl: createFixtureFetch()
    })
    const quotes = await loader.loadQuotes('dkj', 'D261223')
    const history = summarizeQuoteHistory(quotes, { d: '2026-11-02' })
    expect(history?.from).toBeTruthy()
    expect(history?.to).toBeTruthy()
    expect(history?.count).toBeGreaterThanOrEqual(1)
    // 2026-11-01 is equidistant from 10-31 and 11-02; tie-break prefers the later date.
    const nearest = findNearestQuoteRow(quotes, '2026-11-01')
    expect(nearest?.date).toBe('2026-11-02')
    expect(nearest?.clamped).toBe(true)
    expect(nearest?.quote.ask).toBe(99.3512)

    const before = findNearestQuoteRow(quotes, '2026-10-30')
    expect(before?.date).toBe('2026-10-31')
    expect(before?.clamped).toBe(true)

    const exact = resolveQuoteForPurchaseDate({
      requestedDate: '2026-10-31',
      latestQuote: { d: '2026-11-02', ask: 99.35 },
      quotesFile: quotes
    })
    expect(exact).toEqual({
      quote: expect.objectContaining({ d: '2026-10-31', ask: 99.2 }),
      date: '2026-10-31',
      clamped: false,
      calendarStatus: null,
      clampReason: null
    })

    const clamped = resolveQuoteForPurchaseDate({
      requestedDate: '2020-01-01',
      latestQuote: { d: '2026-11-02', ask: 99.35 },
      quotesFile: quotes
    })
    expect(clamped?.clamped).toBe(true)
    expect(clamped?.date).toBeTruthy()
    expect(clamped?.clampReason).toBe('no_quote')

    expect(
      resolveQuoteForPurchaseDate({
        requestedDate: '2026-11-02',
        latestQuote: null,
        quotesFile: { cols: ['d'], rows: [] }
      })
    ).toBeNull()
  })

  it('loads settlement calendar soft-null when missing and HU-VIBER when present (ADR 0046)', async () => {
    const loader = createMarketDataLoader({
      baseUrl: '/privfina/',
      fetchImpl: createFixtureFetch()
    })
    const calendar = await loader.loadSettlementCalendar()
    expect(calendar?.schemaVersion).toBe(2)
    expect(calendar?.calendarId).toBe('HU-VIBER')
    expect(calendar?.source?.id).toBe('mnb-elszamolasforgalmi-naptar')
    expect(calendar?.years?.[0]?.open).toContain('2026-01-10')

    clearMarketDataSessionCache()
    const missing = createMarketDataLoader({
      baseUrl: '/privfina/',
      fetchImpl: async () => new Response('gone', { status: 404 })
    })
    expect(await missing.loadSettlementCalendar()).toBeNull()
  })

  it('loads BUBOR soft-null when missing and 3M series when present (ADR 0045 / 0047)', async () => {
    const loader = createMarketDataLoader({
      baseUrl: '/privfina/',
      fetchImpl: createFixtureFetch()
    })
    const bubor = await loader.loadBubor()
    expect(bubor?.schemaVersion).toBe(2)
    expect(bubor?.metric).toBe('bubor')
    expect(bubor?.source?.id).toBe('mnb-bubor2-xls')
    expect(bubor?.series?.['3M']?.rows?.some((r: [string, number]) => r[0] === '2026-10-19' && r[1] === 5.5)).toBe(
      true
    )

    clearMarketDataSessionCache()
    const missing = createMarketDataLoader({
      baseUrl: '/privfina/',
      fetchImpl: async () => new Response('gone', { status: 404 })
    })
    expect(await missing.loadBubor()).toBeNull()
  })

  it('loads inflation soft-null when missing and mom series when present (ADR 0037 / 0052)', async () => {
    const loader = createMarketDataLoader({
      baseUrl: '/privfina/',
      fetchImpl: createFixtureFetch()
    })
    const inflation = await loader.loadInflation()
    expect(inflation?.schemaVersion).toBe(2)
    expect(inflation?.metric).toBe('cpi_total')
    expect(inflation?.unit).toBe('pct_change')
    expect(inflation?.source?.id).toBe('ksh-stadat-ara0040')
    expect(inflation?.series?.mom?.rows?.some((r: [string, number]) => r[0] === '2026-01')).toBe(true)

    clearMarketDataSessionCache()
    const missing = createMarketDataLoader({
      baseUrl: '/privfina/',
      fetchImpl: async () => new Response('gone', { status: 404 })
    })
    expect(await missing.loadInflation()).toBeNull()
  })

  it('loads the published MNB inflation report and soft-nulls when missing (ADR 0061 / 0062)', async () => {
    const loader = createMarketDataLoader({
      baseUrl: '/privfina/',
      fetchImpl: createFixtureFetch()
    })
    const report = await loader.loadMnbInflationReport()
    expect(report?.source?.id).toBe('mnb-inflation-report')
    expect(report?.latestIssueId).toBe('2026-12')

    clearMarketDataSessionCache()
    const missing = createMarketDataLoader({
      baseUrl: '/privfina/',
      fetchImpl: async () => new Response('gone', { status: 404 })
    })
    expect(await missing.loadMnbInflationReport()).toBeNull()
  })

  it('loads price calendar and annotates clamp reasons from no_price / fetch_failed', async () => {
    const loader = createMarketDataLoader({
      baseUrl: '/privfina/',
      fetchImpl: createFixtureFetch()
    })
    const calendar = await loader.loadPriceCalendar()
    expect(calendar?.schemaVersion).toBe(2)
    expect(calendar?.source?.id).toBe('webkincstar-report-service')
    expect(lookupPriceCalendarStatus(calendar, '2026-11-01')).toBe('no_price')
    expect(lookupPriceCalendarStatus(calendar, '2026-11-03')).toBe('fetch_failed')
    expect(lookupPriceCalendarStatus(calendar, '2026-10-31')).toBe('priced')

    const quotes = await loader.loadQuotes('dkj', 'D261223')
    const weekend = resolveQuoteForPurchaseDate({
      requestedDate: '2026-11-01',
      latestQuote: null,
      quotesFile: quotes,
      priceCalendar: calendar
    })
    expect(weekend?.clamped).toBe(true)
    expect(weekend?.clampReason).toBe('no_price')
    expect(weekend?.calendarStatus).toBe('no_price')
    expect(weekend?.date).toBe('2026-11-02')

    const failed = resolveQuoteForPurchaseDate({
      requestedDate: '2026-11-03',
      latestQuote: null,
      quotesFile: quotes,
      priceCalendar: calendar
    })
    expect(failed?.clamped).toBe(true)
    expect(failed?.clampReason).toBe('fetch_failed')
  })

  it('loads coupon schedules when present and retires flat retail-interest', async () => {
    const loader = createMarketDataLoader({
      baseUrl: '/privfina/',
      fetchImpl: createFixtureFetch()
    })
    const coupons = await loader.loadCoupons('dkj', 'D261223')
    expect(coupons?.schemaVersion).toBe(2)
    expect(coupons?.cols).toEqual(['from', 'to', 'rate'])
    expect(coupons?.rows[0]).toEqual(['2025-12-23', null, null])
    expect(await loader.loadRetailInterest()).toBeNull()
  })

  it('loads ÁKK getCashflow schedules when present (ADR 0049)', async () => {
    const loader = createMarketDataLoader({
      baseUrl: '/privfina/',
      fetchImpl: createFixtureFetch()
    })
    const cashflow = await loader.loadCashflow('ktv', 'A270422B20')
    expect(cashflow?.schemaVersion).toBe(2)
    expect(cashflow?.id).toBe('A270422B20')
    expect(cashflow?.source?.query).toBe('getCashflow')
    expect(cashflow?.cols).toEqual([
      'date',
      'principal',
      'interest',
      'interestPayed',
      'isInterest',
      'isPrincipal'
    ])
    expect(cashflow?.rows.find((r: unknown[]) => r[0] === '2027-01-22')).toEqual([
      '2027-01-22',
      null,
      5.5,
      141,
      true,
      false
    ])
    expect(await loader.loadCashflow('ktv', 'MISSING')).toBeNull()
  })

  it('loads offering records when present (ROADMAP §6l)', async () => {
    const loader = createMarketDataLoader({
      baseUrl: '/privfina/',
      fetchImpl: createFixtureFetch()
    })
    const offering = await loader.loadOffering('pmap', 'A270324I22')
    expect(offering?.schemaVersion).toBe(2)
    expect(offering?.id).toBe('A270324I22')
    expect(offering?.saleWindow).toEqual({ from: '2022-01-21', to: '2023-01-20' })
    expect(offering?.dayCount).toBe('ACT/365F')
    expect(offering?.paymentDates?.[0]).toBe('2022-03-24')
    expect(offering?.source?.disclaimer).toMatch(/nyilvános ajánlattétel/i)
    expect(await loader.loadOffering('pmap', 'MISSING')).toBeNull()
  })

  it('memoizes offering misses in the session cache (ROADMAP §6l)', async () => {
    let hits = 0
    const fetchImpl = async () => {
      hits += 1
      return new Response('gone', { status: 404 })
    }
    const loader = createMarketDataLoader({ baseUrl: '/privfina/', fetchImpl })
    expect(await loader.loadOffering('pmap', 'MISSING')).toBeNull()
    expect(hits).toBe(1)
    expect(await loader.loadOffering('pmap', 'MISSING')).toBeNull()
    expect(hits).toBe(1)
  })

  it('soft-degrades when published files are missing', async () => {
    const loader = createMarketDataLoader({
      baseUrl: '/privfina/',
      fetchImpl: async () => new Response('gone', { status: 404 })
    })

    expect(await loader.loadManifest()).toBeNull()
    const family = await loader.loadFamily('dkj')
    expect(family).toEqual({
      series: [],
      latest: null,
      available: false,
      asOf: null,
      generatedAt: null
    })
    expect(await loader.loadCoupons('dkj', 'D261223')).toBeNull()
    expect(await loader.loadCashflow('ktv', 'A270422B20')).toBeNull()
    expect(await loader.loadPriceCalendar()).toBeNull()
    expect(await loader.loadSettlementCalendar()).toBeNull()
    expect(await loader.loadOffering('pmap', 'A270324I22')).toBeNull()
    expect(await loader.loadRetailInterest()).toBeNull()
  })

  it('caches repeated fetches within the session', async () => {
    let hits = 0
    const fetchImpl = async (input: RequestInfo | URL) => {
      hits += 1
      return createFixtureFetch()(input)
    }
    const loader = createMarketDataLoader({ baseUrl: '/privfina/', fetchImpl })

    await loader.loadFamily('dkj')
    const afterFirst = hits
    await loader.loadFamily('dkj')
    expect(hits).toBe(afterFirst)
  })
})

describe('market-data public surface hygiene', () => {
  it('does not reference akk.hu hosts from public/ sources', () => {
    const publicRoot = resolve(process.cwd(), 'public')
    const stack = [publicRoot]
    const offenders: string[] = []

    while (stack.length > 0) {
      const current = stack.pop()!
      for (const entry of readdirSync(current, { withFileTypes: true })) {
        const full = resolve(current, entry.name)
        if (entry.isDirectory()) {
          stack.push(full)
          continue
        }
        if (!/\.(js|html|css|mjs|ts)$/.test(entry.name)) {
          continue
        }
        const text = readFileSync(full, 'utf8')
        if (/akk\.hu/i.test(text) || /allampapir\.hu/i.test(text)) {
          offenders.push(full.replace(process.cwd() + '/', ''))
        }
      }
    }

    expect(offenders).toEqual([])
  })
})
