/**
 * Public barrel for the inflation estimator primitive (ADR 0061).
 */

export type {
  InflationEstimateGranularity,
  InflationEstimateInput,
  InflationEstimatePoint,
  InflationEstimateResult,
  InflationEstimateTimeframe,
  InflationForecastAlgorithm,
  InflationPctRow,
  InflationYearPctRow,
  MnbInflationOutlook,
  MnbInflationOutlookYear
} from './inflation/types'

export { estimateInflationSeries } from './inflation/estimate'
export { mnbOutlookFromPublishedInflationReport } from './inflation/mnb-outlook'
export { inflationYearAveragesFromMonthly } from './inflation/year-averages'
export type { InflationYearAverage } from './inflation/year-averages'
export type {
  PublishedMnbInflationReportAnnualRow,
  PublishedMnbInflationReportFile,
  PublishedMnbInflationReportIssue
} from './inflation/mnb-outlook'

export {
  DAMPED_HOLT_ALPHA,
  DAMPED_HOLT_BETA,
  DAMPED_HOLT_PHI,
  HORIZON_BLEND_LONG_MONTHS,
  HORIZON_BLEND_SHORT_MONTHS,
  MEAN_REVERSION_RHO_DEFAULT
} from './inflation/algorithms'
