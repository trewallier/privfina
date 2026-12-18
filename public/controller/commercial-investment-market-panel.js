/**
 * Commercial investment market panel — series picker, published-data autofill,
 * discount quote chart, and market field chrome (ADR 0040 / ADR 0056).
 * Extracted from commercial-investment-composer-host.js (ROADMAP §6t).
 */
import { getCommercialInvestmentFamily } from './commercial-investment-family-registry.js'
import { applyFieldChrome } from './field-chrome.js'
import {
  createMarketDataLoader,
  latestQuoteForId,
  resolveQuoteForPurchaseDate,
  summarizeQuoteHistory
} from './market-data-loader.js'
import {
  budapestTodayIso,
  buildMarketAutofillPatch,
  formatOfferingAttributionDisclaimer,
  formatPurchaseOutsideSaleWindowHint,
  formatQuoteForPurchaseHint,
  formatQuoteHistoryRangeHint,
  formatSeriesMaturityStatusHint,
  formatSeriesOptionLabel,
  marketableFieldsMissingFromPatch,
  preferredPurchaseDateForSeries,
  resolveSaleWindow
} from './market-data-autofill.js'
import {
  browserTodayIso,
  ensureDefaultPurchaseDateValue,
  familyHasPrintedFormedSeries,
  filterSeriesForPrintedFormedPreference,
  isPrintedFormedSeries,
  resolveSeriesSelectValue
} from './market-data-composer.js'
import {
  resyncCouponScheduleEngineFields,
  syncCouponScheduleEditorAfterMarket
} from './commercial-investment-coupon-schedule-editor.js'
import { createDiscountQuoteChartController } from './discount-quote-chart.js'
import {
  buildCommercialInvestmentDefaultLabel,
  seriesShortNameForLabel,
  resolveCommercialFamilyShortName,
  shouldAutofillCommercialInvestmentLabel
} from './commercial-investment-label.js'

function emptyCommercialMarketFamilyState() {
  return {
    family: null,
    series: [],
    latest: null,
    available: false,
    asOf: null,
    generatedAt: null,
    couponsById: {},
    cashflowsById: {},
    offeringsById: {},
    priceCalendar: null,
    bubor: null,
    settlementCalendar: null
  }
}

function createCommercialInvestmentMarketPanel({
  form,
  box,
  productInput,
  seriesInput,
  marketRow,
  printedFormedFilterRow,
  hidePrintedFormedInput,
  marketHint,
  marketAttribution,
  defaultProductCode = 'dkj',
  syncPreview = () => {}
} = {}) {
  const marketDataLoader = createMarketDataLoader()
  const discountQuoteChart = createDiscountQuoteChartController()
  let commercialMarketFamilyState = emptyCommercialMarketFamilyState()
  let commercialMarketApplyToken = 0

  function syncDiscountQuoteChart(quotesFile = null) {
    const productCode = productInput?.value || defaultProductCode
    const entry = getCommercialInvestmentFamily(productCode)
    const seriesId = seriesInput?.value || ''
    // Discount commercial hosts (DKJ) show bid/ask % history; coupon-bearing skip.
    if (entry?.composerProfile !== 'discount' || !seriesId || !quotesFile) {
      discountQuoteChart.clear()
      return
    }
    discountQuoteChart.setQuotes(quotesFile)
  }

  function formatCommercialMarketUpdatedHint(generatedAt) {
    if (!generatedAt) {
      return ''
    }
    const raw = String(generatedAt).trim()
    if (!raw) {
      return ''
    }
    const parsed = Date.parse(raw)
    if (!Number.isFinite(parsed)) {
      return `Database updated ${raw}`
    }
    const dateLabel = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Budapest',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(parsed)
    return `Database updated ${dateLabel}`
  }

  function buildCommercialMarketSeriesHint({
    series = null,
    quote = null,
    clampDate = null,
    clampReason = null,
    quoteHistory = null
  } = {}) {
    const parts = []
    if (series) {
      parts.push(formatSeriesMaturityStatusHint(series))
    }
    const quoteDay = quote?.d || null
    const quoteHint = formatQuoteForPurchaseHint(quoteDay)
    if (quoteHint) {
      parts.push(quoteHint)
    }
    const historyHint = formatQuoteHistoryRangeHint(quoteHistory)
    if (historyHint) {
      parts.push(historyHint)
    }
    const updated = formatCommercialMarketUpdatedHint(commercialMarketFamilyState.generatedAt)
    if (updated) {
      parts.push(updated)
    } else if (commercialMarketFamilyState.asOf && !quoteDay) {
      parts.push(`Market data as of ${commercialMarketFamilyState.asOf}`)
    }
    if (clampDate) {
      if (clampReason === 'no_price') {
        parts.push(
          `No treasury prices that day (weekend/holiday) — purchase/settlement clamped to ${clampDate}`
        )
      } else if (clampReason === 'fetch_failed') {
        parts.push(
          `Price calendar fetch incomplete for that day — purchase/settlement clamped to ${clampDate}`
        )
      } else {
        parts.push(`Purchase/settlement clamped to ${clampDate}`)
      }
    }
    return parts.join(' · ')
  }

  function setCommercialMarketHint(message, visible = Boolean(message)) {
    if (!marketHint) {
      return
    }
    marketHint.textContent = message || ''
    marketHint.hidden = !visible
  }

  function setCommercialMarketAttribution({ calendar = null, offering = null } = {}) {
    if (!marketAttribution) {
      return
    }
    const priceDisclaimer =
      calendar &&
      calendar.source &&
      typeof calendar.source.disclaimer === 'string' &&
      calendar.source.disclaimer.trim()
        ? calendar.source.disclaimer.trim()
        : ''
    const offeringDisclaimer = formatOfferingAttributionDisclaimer(offering)
    const disclaimer = [priceDisclaimer, offeringDisclaimer].filter(Boolean).join(' ')
    marketAttribution.textContent = disclaimer
    marketAttribution.hidden = !disclaimer
  }

  function setCommercialMarketRowVisible(visible) {
    if (marketRow) {
      marketRow.hidden = !visible
    }
    if (!visible) {
      setCommercialMarketHint('', false)
      setCommercialMarketAttribution({})
    }
  }

  /** Session UI preference: hide printed formed (nyomdai) series. Default on. */
  function readHidePrintedFormedPreference() {
    if (!hidePrintedFormedInput) return true
    return Boolean(hidePrintedFormedInput.checked)
  }

  function setHidePrintedFormedPreference(hide) {
    if (hidePrintedFormedInput) {
      hidePrintedFormedInput.checked = Boolean(hide)
    }
  }

  function setPrintedFormedFilterRowVisible(visible) {
    if (printedFormedFilterRow) {
      printedFormedFilterRow.hidden = !visible
    }
  }

  function visibleCommercialMarketSeries() {
    return filterSeriesForPrintedFormedPreference(commercialMarketFamilyState.series, {
      hidePrintedFormed: readHidePrintedFormedPreference()
    })
  }

  function readCommercialMarketCurrentFields(family) {
    const entry = getCommercialInvestmentFamily(family)
    if (!entry || !form) {
      return {}
    }
    return entry.readCurrentMarketFields(form)
  }

  function commercialMarketFieldSelectors(family) {
    return getCommercialInvestmentFamily(family)?.marketFieldSelectors || null
  }

  function commercialPurchaseOrSettlementInput(family) {
    const entry = getCommercialInvestmentFamily(family)
    if (!entry?.purchaseOrSettlementSelector || !form) {
      return null
    }
    return form.querySelector(entry.purchaseOrSettlementSelector)
  }

  function reapplyCommercialProductFieldChrome(family) {
    const entry = getCommercialInvestmentFamily(family)
    if (!entry || !form) {
      return
    }
    entry.applySpecToForm({
      form,
      box
    })
  }

  function markCommercialMarketFieldChrome(
    family,
    input,
    { auto = false, unavailable = false } = {}
  ) {
    if (!input) {
      return
    }
    const label = input.closest('label')
    if (!label) {
      return
    }
    const entry = getCommercialInvestmentFamily(family)
    const title = label.querySelector('.label-title')
    const labelClass = entry?.fieldLabelClass
    const labelQuery = labelClass
      ? `.field-label, .${labelClass}`
      : '.field-label, [class$="-field-label"]'
    const labelSpan = title?.querySelector(labelQuery) || null
    const help = label.querySelector('.field-help p')
    const labelClassName =
      labelSpan?.className || labelClass || 'field-label'
    applyFieldChrome(
      label,
      {
        label: labelSpan?.textContent?.trim() || input.name || 'Field',
        description: help?.textContent || '',
        required: Boolean(input.required) || input.hasAttribute('required'),
        role: 'input',
        auto,
        unavailable,
        helpId: input.id ? `${input.id}-help` : undefined,
        labelClassName
      },
      input
    )
  }

  function clearCommercialMarketSourcedFields(family) {
    const map = commercialMarketFieldSelectors(family)
    if (!form || !map) {
      return
    }
    Object.values(map).forEach((selector) => {
      const input = form.querySelector(selector)
      if (!input) {
        return
      }
      delete input.dataset.marketSourced
      input.removeAttribute('title')
    })
    reapplyCommercialProductFieldChrome(family)
    const familyEntry = getCommercialInvestmentFamily(family)
    if (familyEntry?.composerProfile === 'coupon-bearing') {
      syncCouponScheduleEditorAfterMarket(family, form)
    }
  }

  function syncCommercialMarketFieldChrome(family, sourcedNames = []) {
    const map = commercialMarketFieldSelectors(family)
    if (!form || !map) {
      return
    }
    const sourced = new Set(sourcedNames)
    const entry = getCommercialInvestmentFamily(family)
    const marketable = entry?.marketableRequiredFields || []
    reapplyCommercialProductFieldChrome(family)

    marketable.forEach((name) => {
      const selector = map[name]
      if (!selector) {
        return
      }
      const input = form.querySelector(selector)
      if (!input) {
        return
      }
      const isSourced = sourced.has(name)
      const empty = !String(input.value ?? '').trim()
      if (isSourced) {
        input.dataset.marketSourced = 'true'
        input.title = 'Filled from published market data'
        markCommercialMarketFieldChrome(family, input, { auto: true })
      } else if (empty) {
        delete input.dataset.marketSourced
        input.title = 'Not available from published market data'
        markCommercialMarketFieldChrome(family, input, { unavailable: true })
      } else {
        delete input.dataset.marketSourced
        input.removeAttribute('title')
      }
    })
  }

  function applyCommercialMarketFields(family, fields) {
    if (!form || !fields) {
      return
    }
    const map = commercialMarketFieldSelectors(family)
    if (!map) {
      return
    }
    Object.entries(fields).forEach(([name, value]) => {
      const selector = map[name]
      if (!selector) {
        return
      }
      const input = form.querySelector(selector)
      if (!input) {
        return
      }
      if (name === 'couponSchedule') {
        input.value = Array.isArray(value) ? JSON.stringify(value) : ''
      } else if (name === 'akkCashflowInterestByPaymentIso') {
        input.value =
          value != null && typeof value === 'object' ? JSON.stringify(value) : ''
      } else {
        input.value = value == null ? '' : String(value)
      }
      input.dataset.marketSourced = 'true'
      if (input.type !== 'hidden') {
        input.title = 'Filled from published market data'
      }
    })
    const familyEntry = getCommercialInvestmentFamily(family)
    if (familyEntry?.composerProfile === 'coupon-bearing') {
      syncCouponScheduleEditorAfterMarket(family, form)
    }
  }

  /** Empty marketable inputs not present in the new patch so series switches cannot leave stale rates. */
  function clearMarketableFieldsMissingFromPatch(family, sourcedNames = []) {
    const map = commercialMarketFieldSelectors(family)
    if (!form || !map) {
      return
    }
    marketableFieldsMissingFromPatch(family, sourcedNames).forEach((name) => {
      const selector = map[name]
      if (!selector) {
        return
      }
      const input = form.querySelector(selector)
      if (!input) {
        return
      }
      input.value = ''
      delete input.dataset.marketSourced
      input.removeAttribute('title')
    })
    const familyEntry = getCommercialInvestmentFamily(family)
    if (familyEntry?.composerProfile === 'coupon-bearing') {
      syncCouponScheduleEditorAfterMarket(family, form)
    }
  }

  /**
   * Rebuild series <select>.
   * - Pass `''` / `null` to force Manual entry.
   * - Omit the argument (undefined) to keep the current selection when still available.
   */
  function rebuildCommercialMarketSeriesOptions(selectedId) {
    if (!seriesInput) {
      return
    }
    const currentValue = seriesInput.value || ''
    seriesInput.innerHTML = ''
    const manual = document.createElement('option')
    manual.value = ''
    manual.textContent = 'Manual entry'
    seriesInput.appendChild(manual)

    const todayIso = budapestTodayIso()
    const visibleSeries = visibleCommercialMarketSeries()
    visibleSeries.forEach((entry) => {
      const option = document.createElement('option')
      option.value = entry.id
      option.textContent = formatSeriesOptionLabel(entry, todayIso)
      if (entry.status) {
        option.dataset.status = String(entry.status)
      }
      seriesInput.appendChild(option)
    })

    const available = visibleSeries.map((entry) => entry.id)
    seriesInput.value = resolveSeriesSelectValue(selectedId, currentValue, available)
  }

  function handlePrintedFormedFilterChange() {
    const previousId = seriesInput?.value || ''
    rebuildCommercialMarketSeriesOptions(undefined)
    const nextId = seriesInput?.value || ''
    if (previousId && previousId !== nextId) {
      void applyCommercialMarketSelection()
      syncPreview()
    }
  }

  function clearCommercialMarketSelection() {
    if (seriesInput) {
      seriesInput.value = ''
    }
    syncDiscountQuoteChart(null)
  }

  function resetCommercialMarketControls() {
    commercialMarketFamilyState = emptyCommercialMarketFamilyState()
    setPrintedFormedFilterRowVisible(false)
    rebuildCommercialMarketSeriesOptions('')
    clearCommercialMarketSelection()
    setCommercialMarketRowVisible(false)
  }

  async function refreshCommercialMarketFamily(productCode, { restoreMarketSeriesId } = {}) {
    const code = productCode || productInput?.value || defaultProductCode
    const token = ++commercialMarketApplyToken
    const [loaded, priceCalendar, bubor, settlementCalendar] = await Promise.all([
      marketDataLoader.loadFamily(code),
      marketDataLoader.loadPriceCalendar(),
      marketDataLoader.loadBubor(),
      marketDataLoader.loadSettlementCalendar()
    ])
    if (token !== commercialMarketApplyToken) {
      return
    }

    commercialMarketFamilyState = {
      family: code,
      series: loaded.series || [],
      latest: loaded.latest,
      available: Boolean(loaded.available),
      asOf: loaded.asOf,
      generatedAt: loaded.generatedAt || null,
      couponsById: {},
      cashflowsById: {},
      offeringsById: {},
      priceCalendar: priceCalendar || null,
      bubor: bubor || null,
      settlementCalendar: settlementCalendar || null
    }

    if (!commercialMarketFamilyState.available) {
      // Preserve a successfully loaded calendar across family soft-fail so the
      // WebKincstár disclaimer still shows when present (ROADMAP §6i / docs/spec.md).
      const calendar = commercialMarketFamilyState.priceCalendar
      resetCommercialMarketControls()
      commercialMarketFamilyState.priceCalendar = calendar
      setCommercialMarketHint(
        'Published market data unavailable — enter fields manually.',
        true
      )
      if (marketRow) {
        marketRow.hidden = false
      }
      setPrintedFormedFilterRowVisible(false)
      if (seriesInput) {
        seriesInput.disabled = true
      }
      setCommercialMarketAttribution({ calendar })
      clearCommercialMarketSourcedFields(code)
      return
    }

    if (seriesInput) {
      seriesInput.disabled = false
    }

    setCommercialMarketRowVisible(true)
    // Product/family refresh forces Manual entry unless edit restore supplies an id.
    const restoreSeriesId =
      restoreMarketSeriesId !== undefined && restoreMarketSeriesId !== null
        ? String(restoreMarketSeriesId)
        : ''
    const hasPrintedFormed = familyHasPrintedFormedSeries(commercialMarketFamilyState.series)
    setPrintedFormedFilterRowVisible(hasPrintedFormed)
    // Edit restore of a printed formed series: show them so the saved id stays selectable.
    if (restoreSeriesId) {
      const restoredSeries =
        commercialMarketFamilyState.series.find((entry) => entry.id === restoreSeriesId) || null
      if (isPrintedFormedSeries(restoredSeries) && readHidePrintedFormedPreference()) {
        setHidePrintedFormedPreference(false)
      }
    }
    rebuildCommercialMarketSeriesOptions(restoreSeriesId ? restoreSeriesId : '')
    const updated = formatCommercialMarketUpdatedHint(commercialMarketFamilyState.generatedAt)
    const idleHint =
      updated ||
      (commercialMarketFamilyState.asOf
        ? `Market data as of ${commercialMarketFamilyState.asOf}`
        : 'Market data loaded')
    setCommercialMarketHint(idleHint, true)
    setCommercialMarketAttribution({ calendar: commercialMarketFamilyState.priceCalendar })
    if (restoreSeriesId) {
      // Edit restore: keep populateEdit values; only reattach picker + quote chart.
      void (async () => {
        const quotesFile = await marketDataLoader.loadQuotes(code, restoreSeriesId)
        if (token !== commercialMarketApplyToken) {
          return
        }
        if (seriesInput?.value !== restoreSeriesId) {
          return
        }
        const familyEntry = getCommercialInvestmentFamily(code)
        syncDiscountQuoteChart(
          familyEntry?.composerProfile === 'discount' ? quotesFile : null
        )
      })()
      return
    }
    clearCommercialMarketSourcedFields(code)
    syncDiscountQuoteChart(null)
  }

  async function resolveCommercialMarketQuoteLookup(seriesId, requestedDate) {
    const family = commercialMarketFamilyState.family
    if (!family || !seriesId) {
      return { lookup: null, quotesFile: null, latest: null }
    }

    const latest = latestQuoteForId(commercialMarketFamilyState.latest?.quotes, seriesId)
    const quotesFile = await marketDataLoader.loadQuotes(family, seriesId)
    const lookup = resolveQuoteForPurchaseDate({
      requestedDate,
      latestQuote: latest,
      quotesFile,
      priceCalendar: commercialMarketFamilyState.priceCalendar
    })
    return { lookup, quotesFile, latest }
  }

  async function applyCommercialMarketSelection() {
    const token = ++commercialMarketApplyToken
    const family = commercialMarketFamilyState.family
    const seriesId = seriesInput?.value || ''
    if (!family) {
      return
    }
    if (!seriesId) {
      clearCommercialMarketSourcedFields(family)
      syncDiscountQuoteChart(null)
      const updated = formatCommercialMarketUpdatedHint(commercialMarketFamilyState.generatedAt)
      const idleHint =
        updated ||
        (commercialMarketFamilyState.asOf
          ? `Market data as of ${commercialMarketFamilyState.asOf}`
          : commercialMarketFamilyState.available
            ? 'Market data loaded'
            : '')
      setCommercialMarketHint(idleHint, Boolean(idleHint))
      setCommercialMarketAttribution({ calendar: commercialMarketFamilyState.priceCalendar })
      syncPreview()
      return
    }

    const familyEntry = getCommercialInvestmentFamily(family)
    const series =
      commercialMarketFamilyState.series.find((entry) => entry.id === seriesId) || null
    const dateInput = commercialPurchaseOrSettlementInput(family)
    const requestedDate = String(dateInput?.value || '').trim()
    const latestPreview = latestQuoteForId(
      commercialMarketFamilyState.latest?.quotes,
      seriesId
    )
    // Load offering before purchase-date preference so saleWindow comes from the
    // offering when series-adjacent window is missing (ROADMAP §6l).
    const offeringsById = commercialMarketFamilyState.offeringsById || {}
    let offering
    if (Object.prototype.hasOwnProperty.call(offeringsById, seriesId)) {
      offering = offeringsById[seriesId]
    } else {
      offering = await marketDataLoader.loadOffering(family, seriesId)
      if (token !== commercialMarketApplyToken) {
        return
      }
      if (seriesInput?.value !== seriesId) {
        return
      }
      commercialMarketFamilyState.offeringsById = {
        ...offeringsById,
        [seriesId]: offering
      }
    }
    const todayIso = budapestTodayIso() || browserTodayIso()
    const preferredDate = preferredPurchaseDateForSeries({
      series,
      offering,
      todayIso,
      latestQuoteDate: latestPreview?.d || null,
      currentPurchaseDate: requestedDate
    })
    if (dateInput && preferredDate && preferredDate !== requestedDate) {
      dateInput.value = preferredDate
    }
    const { lookup, quotesFile, latest } = await resolveCommercialMarketQuoteLookup(
      seriesId,
      preferredDate || requestedDate
    )
    if (token !== commercialMarketApplyToken) {
      return
    }
    if (seriesInput?.value !== seriesId) {
      return
    }

    // Manual reset when the series has no quote history / latest at all (nearest-date
    // clamp still applies when any history exists for a mismatched purchase date).
    if (!lookup?.quote) {
      if (seriesInput) {
        seriesInput.value = ''
      }
      clearCommercialMarketSourcedFields(family)
      syncDiscountQuoteChart(null)
      setCommercialMarketHint(
        'No published quote history for the selected series — switched to Manual entry.',
        true
      )
      syncPreview()
      return
    }

    // Clamp purchase/settlement to the nearest valid quote date; never mark it auto.
    if (dateInput && lookup.clamped && lookup.date && dateInput.value !== lookup.date) {
      dateInput.value = lookup.date
    }
    const quoteHistory = summarizeQuoteHistory(quotesFile, latest || lookup.quote)

    const current = readCommercialMarketCurrentFields(family)
    if (familyEntry?.composerProfile === 'discount' && dateInput) {
      current.settlementDate = dateInput.value
    } else if (familyEntry?.composerProfile === 'coupon-bearing' && dateInput) {
      current.purchaseDate = dateInput.value
    }

    let coupons = commercialMarketFamilyState.couponsById?.[seriesId] || null
    if (!coupons && familyEntry?.composerProfile === 'coupon-bearing') {
      coupons = await marketDataLoader.loadCoupons(family, seriesId)
      if (token !== commercialMarketApplyToken) {
        return
      }
      if (coupons) {
        commercialMarketFamilyState.couponsById = {
          ...(commercialMarketFamilyState.couponsById || {}),
          [seriesId]: coupons
        }
      }
    }

    let cashflow = commercialMarketFamilyState.cashflowsById?.[seriesId] || null
    if (!cashflow && familyEntry?.composerProfile === 'coupon-bearing') {
      cashflow = await marketDataLoader.loadCashflow(family, seriesId)
      if (token !== commercialMarketApplyToken) {
        return
      }
      if (cashflow) {
        commercialMarketFamilyState.cashflowsById = {
          ...(commercialMarketFamilyState.cashflowsById || {}),
          [seriesId]: cashflow
        }
      }
    }

    const patch = buildMarketAutofillPatch({
      family,
      series,
      quote: lookup.quote,
      coupons,
      offering,
      cashflow,
      current,
      bubor: commercialMarketFamilyState.bubor,
      settlementCalendar: commercialMarketFamilyState.settlementCalendar
    })
    clearMarketableFieldsMissingFromPatch(family, patch.sourced)
    // Engine-sync cashflow fields are not marketable-required; clear when absent
    // so series switches cannot leave stale interestPayed maps (ADR 0049).
    const sourcedSet = new Set(patch.sourced || [])
    for (const name of ['face', 'akkCashflowInterestByPaymentIso', 'periodMonths']) {
      if (sourcedSet.has(name)) continue
      const selector = commercialMarketFieldSelectors(family)?.[name]
      if (!selector || !form) continue
      const input = form.querySelector(selector)
      if (!input) continue
      input.value = ''
      delete input.dataset.marketSourced
      input.removeAttribute('title')
    }
    applyCommercialMarketFields(family, patch.fields)
    syncCommercialMarketFieldChrome(family, patch.sourced)
    const periodRate =
      patch.fields.annualCouponRatePct != null &&
      Number.isFinite(Number(patch.fields.annualCouponRatePct))
        ? Number(patch.fields.annualCouponRatePct)
        : null
    const rateHint =
      periodRate != null
        ? `Period kamat ${periodRate.toLocaleString('hu-HU', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 3
          })}%`
        : ''
    const softHint = Array.isArray(patch.softHints) ? patch.softHints.filter(Boolean).join(' · ') : ''
    const purchaseIso =
      familyEntry?.composerProfile === 'discount'
        ? String(current.settlementDate || dateInput?.value || '').trim()
        : String(current.purchaseDate || dateInput?.value || '').trim()
    const saleWindow = resolveSaleWindow(series, offering)
    const windowHint = formatPurchaseOutsideSaleWindowHint(purchaseIso, saleWindow)
    const baseHint = buildCommercialMarketSeriesHint({
      series,
      quote: lookup.quote,
      clampDate: lookup.clamped && lookup.date ? lookup.date : null,
      clampReason: lookup.clamped ? lookup.clampReason || null : null,
      quoteHistory
    })
    const hint = [baseHint, rateHint, softHint, windowHint].filter(Boolean).join(' · ')
    setCommercialMarketHint(hint, Boolean(hint))
    setCommercialMarketAttribution({
      calendar: commercialMarketFamilyState.priceCalendar,
      offering
    })
    syncDiscountQuoteChart(
      familyEntry?.composerProfile === 'discount' ? quotesFile : null
    )
    syncDefaultCommercialInvestmentLabel(series)
    syncPreview()
  }

  function ensureDefaultPurchaseDate(input) {
    ensureDefaultPurchaseDateValue(input, browserTodayIso())
  }

  function resolveSelectedSeriesName(seriesId) {
    const id = String(seriesId || '').trim()
    if (!id) return ''
    const series =
      commercialMarketFamilyState.series.find((entry) => entry.id === id) || null
    return seriesShortNameForLabel(series, id)
  }

  function syncDefaultCommercialInvestmentLabel(series) {
    const labelInput = form?.querySelector?.('#commercial-investment-label')
    if (!labelInput) return
    const productCode =
      String(productInput?.value || '').trim() || defaultProductCode
    const familyEntry = getCommercialInvestmentFamily(productCode)
    const familyShort = resolveCommercialFamilyShortName(familyEntry?.productSpec)
    const seriesShort = seriesShortNameForLabel(series)
    const nextDefault = buildCommercialInvestmentDefaultLabel(familyShort, seriesShort)
    if (!nextDefault) return
    const previousDefault = String(labelInput.dataset.commercialDefaultLabel || '').trim()
    if (!shouldAutofillCommercialInvestmentLabel(labelInput.value, previousDefault)) {
      return
    }
    labelInput.value = nextDefault
    labelInput.dataset.commercialDefaultLabel = nextDefault
  }

  function stampCommercialMarketIdentity(bundle) {
    if (!bundle) {
      return bundle
    }
    const seriesId = String(seriesInput?.value || '').trim()
    const productCode =
      String(productInput?.value || '').trim() || defaultProductCode
    const family = getCommercialInvestmentFamily(productCode)?.marketFamily
    const seriesName = resolveSelectedSeriesName(seriesId)
    const config = { ...(bundle.config || {}) }
    if (seriesId && family) {
      config.marketSeriesId = seriesId
      config.marketFamily = family
      if (seriesName) {
        config.marketSeriesName = seriesName
      } else {
        delete config.marketSeriesName
      }
    } else {
      delete config.marketSeriesId
      delete config.marketFamily
      delete config.marketSeriesName
    }
    bundle.config = config
    return bundle
  }

  function bindCommercialPurchaseSettlementAutofill(input) {
    if (!input) {
      return
    }
    input.addEventListener('change', () => {
      const productCode = productInput?.value || ''
      const familyEntry = getCommercialInvestmentFamily(productCode)
      if (familyEntry?.composerProfile === 'coupon-bearing') {
        resyncCouponScheduleEngineFields(productCode, form)
      }
      if (!seriesInput?.value) {
        return
      }
      void applyCommercialMarketSelection()
    })
  }

  return {
    getState: () => commercialMarketFamilyState,
    getFamilyState: () => commercialMarketFamilyState,
    getLoader: () => marketDataLoader,
    resetControls: resetCommercialMarketControls,
    clearSelection: clearCommercialMarketSelection,
    refreshFamily: refreshCommercialMarketFamily,
    applySelection: applyCommercialMarketSelection,
    bindPurchaseSettlementAutofill: bindCommercialPurchaseSettlementAutofill,
    stampMarketIdentity: stampCommercialMarketIdentity,
    commercialPurchaseOrSettlementInput,
    rebuildSeriesOptions: rebuildCommercialMarketSeriesOptions,
    handlePrintedFormedFilterChange,
    setRowVisible: setCommercialMarketRowVisible,
    syncFieldChrome: syncCommercialMarketFieldChrome,
    clearSourcedFields: clearCommercialMarketSourcedFields,
    ensureDefaultPurchaseDate
  }
}

export { createCommercialInvestmentMarketPanel }
