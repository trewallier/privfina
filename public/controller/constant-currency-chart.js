/**
 * Visualization Workspace constant-currency overlay adapter (ADR 0052 / ADR 0055 / §5g Feature C).
 */

import {
  buildBuborAccumulation,
  buildMomChainIndexWithLocfProjection,
  buildRebasedSeries,
  buborFactorOnDay,
  buborObservationFrontier,
  cpiIndexOnDay,
  mergeRebasedOverlaysIntoCumulativeSeries
} from '@finance_engine/instruments/constant_currency'
import { createMarketDataLoader } from './market-data-loader.js'

export const DEFAULT_BUBOR_REBASE_TENOR = '3M'

export const CANONICAL_BUBOR_TENORS = Object.freeze([
  'ON',
  '1W',
  '2W',
  '1M',
  '2M',
  '3M',
  '4M',
  '5M',
  '6M',
  '7M',
  '8M',
  '9M',
  '10M',
  '11M',
  '12M'
])

/**
 * @param {unknown} inflationFile
 * @returns {Array<[string, number]>}
 */
export function momRowsFromInflationFile(inflationFile) {
  const rows = inflationFile?.series?.mom?.rows
  if (!Array.isArray(rows)) {
    return []
  }
  return rows
    .filter((entry) => Array.isArray(entry) && entry.length >= 2)
    .map((entry) => [String(entry[0]), Number(entry[1])])
}

/**
 * @param {unknown} buborFile
 * @param {string} tenor
 * @returns {Array<[string, number]>}
 */
export function fixingRowsFromBuborFile(buborFile, tenor) {
  const rows = buborFile?.series?.[tenor]?.rows
  if (!Array.isArray(rows)) {
    return []
  }
  return rows
    .filter((entry) => Array.isArray(entry) && entry.length >= 2)
    .map((entry) => [String(entry[0]), Number(entry[1])])
}

/**
 * @param {unknown} buborFile
 * @returns {string[]}
 */
export function listBuborTenors(buborFile) {
  if (Array.isArray(buborFile?.tenors) && buborFile.tenors.length) {
    return buborFile.tenors.map(String)
  }
  return [...CANONICAL_BUBOR_TENORS]
}

/**
 * Sync merge of inflation/BUBOR overlays onto cumulative (+ position) rows.
 * Returns series rows plus per-overlay observation frontiers for dashed projected tails.
 * @param {{
 *   cumulativeSeries: Array<Record<string, unknown>>,
 *   referenceDate?: string,
 *   buborTenor?: string,
 *   inflationFile?: object|null,
 *   buborFile?: object|null
 * }} args
 * @returns {{
 *   series: Array<Record<string, unknown>>,
 *   dashAfterByKey: Record<string, string>
 * }}
 */
export function mergeConstantCurrencyOverlays({
  cumulativeSeries,
  referenceDate = '',
  buborTenor = DEFAULT_BUBOR_REBASE_TENOR,
  inflationFile = null,
  buborFile = null
} = {}) {
  const series = Array.isArray(cumulativeSeries) ? cumulativeSeries : []
  /** @type {Record<string, string>} */
  const dashAfterByKey = {}
  if (!series.length || !referenceDate) {
    return {
      series: mergeRebasedOverlaysIntoCumulativeSeries(series, {}),
      dashAfterByKey
    }
  }

  const totals = series.map((point) => ({
    date: String(point.date),
    cumulativeTotal: Number(point.cumulativeTotal)
  }))
  const dates = totals.map((point) => point.date).sort((a, b) => a.localeCompare(b))
  const windowEnd = [referenceDate, dates[dates.length - 1]]
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b))
    .at(-1)

  let inflationRebased = []
  const momRows = momRowsFromInflationFile(inflationFile)
  if (momRows.length) {
    const throughYm = windowEnd && /^\d{4}-\d{2}-\d{2}$/.test(windowEnd) ? windowEnd.slice(0, 7) : undefined
    const projected = buildMomChainIndexWithLocfProjection(momRows, { throughYm })
    inflationRebased = buildRebasedSeries({
      cumulativeSeries: totals,
      referenceDate,
      getIndexOnDay: (day) => cpiIndexOnDay(projected.chain, day)
    })
    if (
      projected.lastObservationDate &&
      inflationRebased.some((point) => point.date > projected.lastObservationDate)
    ) {
      dashAfterByKey.inflationRebased = projected.lastObservationDate
    }
  }

  let buborRebased = []
  const fixings = fixingRowsFromBuborFile(buborFile, buborTenor)
  if (fixings.length) {
    const fromIso = [referenceDate, dates[0]].filter(Boolean).sort((a, b) => a.localeCompare(b))[0]
    const toIso = windowEnd
    const accum = buildBuborAccumulation({ fixings, fromIso, toIso })
    buborRebased = buildRebasedSeries({
      cumulativeSeries: totals,
      referenceDate,
      getIndexOnDay: (day) => buborFactorOnDay(accum, day)
    })
    const frontier = buborObservationFrontier(fixings, toIso)
    if (frontier && buborRebased.some((point) => point.date > frontier)) {
      dashAfterByKey.buborRebased = frontier
    }
  }

  return {
    series: mergeRebasedOverlaysIntoCumulativeSeries(series, {
      inflationRebased,
      buborRebased
    }),
    dashAfterByKey
  }
}

/**
 * Async enrichment used by viz refresh: soft-fail missing refs → no overlay keys.
 */
export async function enrichCumulativeSeriesWithConstantCurrency({
  cumulativeSeries,
  referenceDate = '',
  buborTenor = DEFAULT_BUBOR_REBASE_TENOR,
  marketDataLoader = createMarketDataLoader()
} = {}) {
  const [inflationFile, buborFile] = await Promise.all([
    Promise.resolve(marketDataLoader.loadInflation()).catch(() => null),
    Promise.resolve(marketDataLoader.loadBubor()).catch(() => null)
  ])
  const merged = mergeConstantCurrencyOverlays({
    cumulativeSeries,
    referenceDate,
    buborTenor,
    inflationFile,
    buborFile
  })
  return {
    series: merged.series,
    dashAfterByKey: merged.dashAfterByKey,
    inflationFile,
    buborFile
  }
}

/**
 * Bind shared T + BUBOR tenor chrome (session-only).
 * @param {{
 *   referenceInput?: HTMLInputElement|null,
 *   tenorSelect?: HTMLSelectElement|null,
 *   getDefaultReferenceDate?: () => string,
 *   onChange?: () => void
 * }} [options]
 */
export function createConstantCurrencyChrome({
  referenceInput = typeof document !== 'undefined'
    ? document.getElementById('chart-rebase-reference')
    : null,
  tenorSelect = typeof document !== 'undefined'
    ? document.getElementById('chart-rebase-bubor-tenor')
    : null,
  getDefaultReferenceDate = () => '',
  onChange = () => {}
} = {}) {
  let referenceDate = ''
  let buborTenor = DEFAULT_BUBOR_REBASE_TENOR

  const syncReferenceInput = () => {
    if (referenceInput && referenceDate && referenceInput.value !== referenceDate) {
      referenceInput.value = referenceDate
    }
  }

  const ensureReferenceDate = (fallback = '') => {
    if (referenceDate) {
      syncReferenceInput()
      return referenceDate
    }
    const next = String(referenceInput?.value || fallback || getDefaultReferenceDate() || '').trim()
    referenceDate = next
    syncReferenceInput()
    return referenceDate
  }

  const populateTenors = (buborFile) => {
    if (!tenorSelect) {
      return
    }
    const tenors = listBuborTenors(buborFile)
    const previous = buborTenor
    tenorSelect.innerHTML = ''
    for (const tenor of tenors) {
      const option = document.createElement('option')
      option.value = tenor
      option.textContent = tenor
      tenorSelect.appendChild(option)
    }
    buborTenor = tenors.includes(previous)
      ? previous
      : tenors.includes(DEFAULT_BUBOR_REBASE_TENOR)
        ? DEFAULT_BUBOR_REBASE_TENOR
        : tenors[0] || DEFAULT_BUBOR_REBASE_TENOR
    tenorSelect.value = buborTenor
  }

  if (referenceInput) {
    referenceInput.addEventListener('change', () => {
      referenceDate = String(referenceInput.value || '').trim()
      onChange()
    })
  }
  if (tenorSelect) {
    tenorSelect.addEventListener('change', () => {
      buborTenor = String(tenorSelect.value || DEFAULT_BUBOR_REBASE_TENOR)
      onChange()
    })
    populateTenors(null)
  }

  return {
    ensureReferenceDate,
    getReferenceDate: () => referenceDate,
    getBuborTenor: () => buborTenor,
    populateTenors,
    setReferenceDate(iso) {
      referenceDate = String(iso || '').trim()
      syncReferenceInput()
    }
  }
}
