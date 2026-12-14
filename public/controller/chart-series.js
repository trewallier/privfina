/**
 * Named series registry helpers for the Visualization Workspace chart (§5g Feature A).
 * Visibility filtering and crosshair composition live here; series math stays elsewhere.
 */

import { formatAxisAmount, formatDateLabel } from '../render.js'

/** Stable id for the cumulative signed total-amount series. */
export const CHART_SERIES_TOTAL_ID = 'totalAmount'

/** Stable id for the position-value series (ADR 0051 / §5g Feature B). */
export const CHART_SERIES_POSITION_ID = 'positionValue'

/** Stable id for the inflation-rebased overlay (ADR 0052 / §5g Feature C). */
export const CHART_SERIES_INFLATION_ID = 'inflationRebased'

/** Stable id for the BUBOR-rebased overlay (ADR 0052 / §5g Feature C). */
export const CHART_SERIES_BUBOR_ID = 'buborRebased'

/** Default registered series for the viz chart (Features A–C). */
export const DEFAULT_VIZ_CHART_SERIES = Object.freeze([
  Object.freeze({
    id: CHART_SERIES_TOTAL_ID,
    key: 'cumulativeTotal',
    label: 'Total amount',
    colorThemeKey: 'series'
  }),
  Object.freeze({
    id: CHART_SERIES_POSITION_ID,
    key: 'positionValue',
    label: 'Position value',
    colorThemeKey: 'seriesPosition'
  }),
  Object.freeze({
    id: CHART_SERIES_INFLATION_ID,
    key: 'inflationRebased',
    label: 'Inflation-adjusted',
    colorThemeKey: 'seriesInflation'
  }),
  Object.freeze({
    id: CHART_SERIES_BUBOR_ID,
    key: 'buborRebased',
    label: 'BUBOR-adjusted',
    colorThemeKey: 'seriesBubor'
  })
])

/**
 * @param {Array<{ id: string }>} seriesDefs
 * @returns {Record<string, boolean>}
 */
export function defaultSeriesVisibility(seriesDefs = DEFAULT_VIZ_CHART_SERIES) {
  const visibility = {}
  for (const def of seriesDefs) {
    visibility[def.id] = true
  }
  return visibility
}

/**
 * Soft-fail helper: keep core total/position defs always; drop overlay defs that have
 * no finite values in the loaded series (empty paths → hide eye toggles).
 * @param {Array<{ id: string, key: string }>} seriesDefs
 * @param {Array<Record<string, unknown>> | null | undefined} points
 */
export function filterSeriesDefsWithPresentData(seriesDefs, points) {
  const defs = Array.isArray(seriesDefs) ? seriesDefs : []
  const rows = Array.isArray(points) ? points : []
  return defs.filter((def) => {
    if (def.id === CHART_SERIES_TOTAL_ID || def.id === CHART_SERIES_POSITION_ID) {
      return true
    }
    return rows.some((point) => {
      const raw = point?.[def.key]
      return raw != null && raw !== '' && Number.isFinite(Number(raw))
    })
  })
}

/**
 * @param {Array<{ id: string, key: string, label: string, color?: string, colorThemeKey?: string }>} seriesDefs
 * @param {Record<string, boolean> | null | undefined} visibility
 * @param {Record<string, string> | null | undefined} themeColors
 * @param {Record<string, string> | null | undefined} dashAfterByKey
 *   Map of series data key → ISO day; points after that day render dashed (ADR 0052).
 * @returns {Array<{ key: string, label: string, color?: string, dashAfterDate?: string }>}
 */
export function filterVisibleLines(
  seriesDefs,
  visibility,
  themeColors = null,
  dashAfterByKey = null
) {
  const defs = Array.isArray(seriesDefs) ? seriesDefs : []
  return defs
    .filter((def) => !visibility || visibility[def.id] !== false)
    .map((def) => {
      const themeKey = def.colorThemeKey || 'series'
      const color =
        def.color ||
        (themeColors && themeColors[themeKey] ? themeColors[themeKey] : undefined)
      const dashAfterDate =
        dashAfterByKey && typeof dashAfterByKey[def.key] === 'string'
          ? dashAfterByKey[def.key]
          : undefined
      return {
        key: def.key,
        label: def.label || def.key,
        ...(color ? { color } : {}),
        ...(dashAfterDate ? { dashAfterDate } : {})
      }
    })
}

/**
 * Build a crosshair payload for visible series at a shared date point.
 * Day-delta is only computed for `cumulativeTotal` when that series is visible.
 *
 * @param {Record<string, unknown>} point
 * @param {Record<string, unknown> | null | undefined} previous
 * @param {Array<{ key: string, label: string }>} visibleDefs
 * @param {{ formatY?: (value: number) => string, formatDate?: (iso: string) => string, formatDelta?: (value: number) => string }} [formatters]
 */
export function buildCrosshairTooltip(point, previous, visibleDefs, formatters = {}) {
  if (!point || !point.date) {
    return null
  }

  const formatY = typeof formatters.formatY === 'function' ? formatters.formatY : formatAxisAmount
  const formatDate =
    typeof formatters.formatDate === 'function' ? formatters.formatDate : formatDateLabel
  const formatDelta =
    typeof formatters.formatDelta === 'function' ? formatters.formatDelta : formatAxisAmount

  const defs = Array.isArray(visibleDefs) ? visibleDefs : []
  /** @type {Record<string, number>} */
  const values = {}
  const valueParts = []

  for (const def of defs) {
    const raw = point[def.key]
    if (raw == null || !Number.isFinite(Number(raw))) {
      continue
    }
    const number = Number(raw)
    values[def.key] = number
    valueParts.push(`${def.label}: ${formatY(number)}`)
  }

  let dayDelta = null
  if (
    Object.prototype.hasOwnProperty.call(values, 'cumulativeTotal') &&
    previous &&
    previous.cumulativeTotal != null &&
    Number.isFinite(Number(previous.cumulativeTotal))
  ) {
    dayDelta = values.cumulativeTotal - Number(previous.cumulativeTotal)
  }

  const deltaPart =
    dayDelta !== null && dayDelta !== undefined ? ` · day ${formatDelta(dayDelta)}` : ''
  const valuesPart = valueParts.length ? ` · ${valueParts.join(' · ')}` : ''
  const tooltipText = `${formatDate(String(point.date))}${valuesPart}${deltaPart}`

  const primaryKey = defs[0]?.key || 'cumulativeTotal'

  return {
    date: point.date,
    values,
    valueKey: primaryKey,
    cumulativeTotal: values.cumulativeTotal,
    dayDelta,
    tooltipText,
    [primaryKey]: values[primaryKey]
  }
}
