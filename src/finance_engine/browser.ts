/**
 * Browser-safe finance-engine surface for the Vite SPA (ADR 0032 / ROADMAP §6a).
 * Re-exports instrument, eval, and date primitives only.
 * Do not re-export product_specs loaders that use Node fs/path.
 */

export type { CashFlow, GeneratedCashFlow, InstrumentBundle, InstrumentType } from './models'
export { CashFlowDirection } from './models'

export {
  parseIsoDate,
  formatIsoDate,
  daysInMonthUtc,
  isWeekendUtc,
  toHolidaySet,
  toBusinessCalendarSets,
  businessCalendarFromYearBlocks,
  isBusinessDayUtc,
  nthBusinessDayBefore,
  rollBusinessDay,
  lastBusinessDayOnOrBefore
} from './date_utils'
export type { BusinessCalendar, BusinessDayHolidays, BusinessCalendarSets } from './date_utils'

export {
  EvalResultCache,
  fingerprintRecurringDefinition,
  buildRecurringEvaluateCacheKey,
  buildRecurringExpandCacheKey,
  buildInstrumentRangeCacheKey,
  sharedEvalResultCache,
  evaluateRecurringWithCache
} from './eval_cache'
export type { EvalCacheKind, EvalCacheStats } from './eval_cache'

export { generateRecurringCashFlows, evaluateRecurring } from './recurring'

export {
  yearFractionEqualMonths,
  yearFractionActualDays,
  netDrawdownWithUpfrontCosts,
  roundThmPercent,
  thmPresentValue,
  calculateThm,
  buildThmFlowsFromMonthly,
  computeThmPct,
  expandScheduleToMonthlyPayments,
  calculateThmFromMonthlyRepayments
} from './instruments/thm'

export {
  calendarDaysBetween,
  ebkmYearFraction,
  roundEbkmPercent,
  buildEbkmFlowsFromLegs,
  ebkmPresentValue,
  calculateEbkm,
  calculateEbkmFromLegs,
  resolveHomeSavingsEbkmPayoutDate,
  buildEbkmLegsFromHomeSavingsCashFlows,
  calculateEbkmFromHomeSavingsCashFlows
} from './instruments/ebkm'

export {
  calculateLoanMonthlyInstallment,
  monthlyInterestRateFromAnnual,
  resolveLoanSchedule,
  simulateLoanAmortization,
  createLoanRepaymentPreview,
  walkLoanAmortizationCashSteps,
  remainingPrincipalAsOf,
  generateLoanInstrumentCashFlows,
  createLoanInstrumentBundle
} from './instruments/loan'
export type { LoanAmortizationCashStep } from './instruments/loan'

export {
  applyFeesAndDiscounts,
  evaluateGrossFeeAmount,
  evaluatePrepaymentExitFee,
  findEvaluablePrepaymentFee,
  DEFAULT_REPRESENTATIVE_EXCLUDED_FEE_NAMES
} from './instruments/loan_fees'
export type {
  AppliedFeeLine,
  CreditCostPackage,
  FeeApplicationOptions,
  ProductDiscountDefinition,
  ProductFeeDefinition
} from './instruments/loan_fees'

export {
  buildPositionValueSeries,
  cashFlowTotalThrough,
  createDefaultItemValuationPolicy,
  mergePositionValueIntoCumulativeSeries
} from './instruments/position_value'
export type {
  ItemValuationPolicy,
  PositionValueItemInput,
  PositionValueItemKind,
  PositionValuePoint
} from './instruments/position_value'

export {
  buildBuborAccumulation,
  buildMomChainIndex,
  buildMomChainIndexWithLocfProjection,
  buildRebasedSeries,
  buborFactorOnDay,
  buborObservationFrontier,
  cpiIndexOnDay,
  createDefaultConstantCurrencyRebasePolicy,
  lastIsoDayOfYearMonth,
  mergeRebasedOverlaysIntoCumulativeSeries
} from './instruments/constant_currency'
export type {
  BuborAccumulationPoint,
  BuborFixingRow,
  ConstantCurrencyRebasePolicy,
  CpiIndexPoint,
  CumulativeTotalPoint,
  IndexOnDay,
  MomChainWithProjection,
  MomPctRow,
  RebasedPoint
} from './instruments/constant_currency'

export {
  estimateInflationSeries,
  mnbOutlookFromPublishedInflationReport,
  inflationYearAveragesFromMonthly
} from './inflation'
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
} from './inflation'

export {
  createInvestmentMaturityPreview,
  generateInvestmentInstrumentCashFlows,
  createInvestmentInstrumentBundle
} from './instruments/investment'

export {
  deriveBmapRateOutputs,
  deriveBmapAccruedInterestAmount,
  generateBmapQuarterlyCouponFlows
} from './instruments/bmap'

export {
  derivePmapRateOutputs,
  derivePmapAccruedInterestAmount,
  generatePmapAnnualCouponFlows,
  generateCouponFlowsWithFrequency,
  PMAP_COUPON_FREQUENCY_MONTHS
} from './instruments/pmap'

export {
  deriveFixmapRateOutputs,
  deriveFixmapAccruedInterestAmount,
  generateFixmapQuarterlyCouponFlows,
  generateFixmapAnnualCouponFlows,
  FIXMAP_COUPON_FREQUENCY_MONTHS
} from './instruments/fixmap'
export type { FixmapRateOutputs, FixmapSpecInputs } from './instruments/fixmap'

export {
  deriveKtvRateOutputs,
  deriveKtvAccruedInterestAmount,
  deriveKtvPurchaseAmount,
  generateKtvAnnualCouponFlows,
  listKtvFloatPeriodTurnsIso,
  generateKtvFloatCouponFlows,
  resolveKtvFloatAccrualStartIso,
  isKtvFloatSpecInputs,
  scaleAkkInterestPayedHuf,
  KTV_FLOAT_DAY_COUNT,
  KTV_FLOAT_DEFAULT_PERIOD_MONTHS
} from './instruments/ktv'
export type { KtvRateOutputs, KtvSpecInputs, KtvAkkCashflowInterestLeg } from './instruments/ktv'

export {
  lookupBuborFixingPct,
  resolveMakFloatAnnualRatePct,
  resolveMakFloatObservationDateIso
} from './instruments/mak_float_rate'
export type {
  MakFloatIndexReset,
  BuborLookupSource,
  SettlementCalendarLookupSource,
  ResolveMakFloatAnnualRateArgs
} from './instruments/mak_float_rate'

export {
  deriveMappRateOutputs,
  deriveMappAccruedInterestAmount,
  resolveMappAccrualStartIso,
  normalizeMappCouponFrequencyMonths,
  mappRegularPeriodRatePct,
  mappFirstPeriodRatePct,
  listMappPaymentDatesIso,
  listMappIntermediateKamatjuttatasDatesIso,
  resolveMappCompoundedFaceAsOf,
  generateMappCouponFlows,
  generateMappSemiAnnualCouponFlows
} from './instruments/mapp'
export type { MappRateOutputs, MappSpecInputs } from './instruments/mapp'

export type {
  EarlySalePriceModel,
  EarlySaleProceedsInput,
  ApplyPrematureSaleInput,
  ApplyPrematureSaleResult
} from './instruments/early_sale'
export {
  signedCashFlowSum,
  resolveSaleSettleDate,
  applyPrematureSaleToCashFlows,
  resolveSaleProceedsHuf,
  scaleFaceAndAccruedForSoldFace,
  hasPrematureSaleThrough
} from './instruments/early_sale'
export type {
  GovsecPositionKey,
  GovsecBuyLot,
  GovsecSaleLeg,
  FifoSaleAllocation,
  BuyLotReconcileResult,
  SaleLegReconcileResult,
  ReconcileGovsecPositionInput,
  ReconcileGovsecPositionResult
} from './instruments/securities_position'
export {
  availableFaceAsOf,
  allocateSaleFaceFifo,
  allocateSalesFifo,
  scaleLifecycleFlowsAfterPartialSale,
  reconcileGovsecPosition,
  remainingFaceForBuyAsOf
} from './instruments/securities_position'
export {
  MAPP_NET_PAR_WINDOW_BUSINESS_DAYS,
  isMappNetParCountableBusinessDay,
  listMappNetParWindowDates,
  buildMappNetParWindowSet,
  isInMappNetParWindow
} from './instruments/mapp_sale_window'

export {
  deriveBabaRateOutputs,
  deriveBabaAccruedInterestAmount,
  resolveBabaAccrualStartIso,
  babaFirstPeriodRatePct,
  babaTechnicalAnniversaryDates,
  roundCouponRatePctToHundredth,
  listBabaPaymentDatesIso,
  generateBabaAnnualCouponFlows
} from './instruments/baba'
export type { BabaRateOutputs, BabaSpecInputs } from './instruments/baba'

export {
  actActIsdaYearFraction,
  accrueInterestAmount,
  annualizeDkjSimpleReturnPct,
  calendarDaysBetweenIso,
  dayCountDenominator,
  deriveDkjRemainingDays,
  isActActDayCountConvention,
  normalizeDayCountConvention,
  resolveAccrualStartIso,
  resolveCouponRatePct,
  resolveCoveringCouponPeriod,
  DEFAULT_GOVERNMENT_SECURITY_DAY_COUNT
} from './instruments/day_count'
export type { CouponSchedulePeriod, DayCountConvention } from './instruments/day_count'

export { generateSalaryInstrumentCashFlows } from './instruments/salary'
export { generateSubscriptionInstrumentCashFlows } from './instruments/subscription'

export {
  DEFAULT_HOME_SAVINGS_DEPOSIT_INTEREST_ANNUAL_RATE_PCT,
  DEFAULT_HOME_SAVINGS_MAX_CONTRACT_AMOUNT,
  DEFAULT_HOME_SAVINGS_MIN_CONTRACT_AMOUNT,
  DEFAULT_HOME_SAVINGS_PREMIUM_TIERS,
  DEFAULT_HOME_SAVINGS_SAVINGS_RATE_PERMILLE,
  HOME_SAVINGS_KIUTALASI_PERIOD_CUTOVER_DATE,
  HOME_SAVINGS_KIUTALASI_PERIOD_MONTHS,
  HOME_SAVINGS_KIUTALASI_PERIOD_MONTHS_BEFORE_CUTOVER,
  buildHomeSavingsAszfEbkmCashFlows,
  calculateEbkmFromHomeSavingsInstrument,
  ceilToTenForint,
  resolveKiutalasiPeriodMonths,
  resolveKiutalasiPeriodMonthsForContractStart,
  resolveMonthlyDepositFromContractAmount,
  resolveContractAmountFromMonthlyDeposit,
  resolveHomeSavingsMaturityPayoutDate,
  resolveHomeSavingsPremiumRatePct,
  calculateHomeSavingsDepositInterest,
  resolveHomeSavingsSchedule,
  generateHomeSavingsInstrumentCashFlows,
  createHomeSavingsInstrumentBundle
} from './instruments/home_savings'

