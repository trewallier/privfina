/**
 * Thin re-export barrel for list + chart rendering (ADR 0056 / ROADMAP §6t).
 * Prefer importing from render-list.js or render-chart.js in new code.
 */
export {
  buildConfiguredRows,
  renderConfiguredTable,
  renderConfiguredCards,
  renderConfiguredLists,
  renderActionIcon,
  formatSignedAmount
} from './render-list.js'

export {
  renderChart,
  readChartThemeColors,
  updateChartCrosshair,
  downsampleSeriesForChart,
  formatAxisAmount,
  formatAxisPercent,
  formatDateLabel,
  buildHoldPath,
  buildLinearPath,
  buildHoldAreaPath
} from './render-chart.js'
