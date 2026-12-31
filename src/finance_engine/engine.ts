import type { CashFlow } from './models'
import { CashFlowDirection } from './models'
import type { CalculationEngine, CumulativePoint, OneTimeCashFlowInput } from './interfaces'
import {
  generateSalaryInstrumentCashFlows,
  generateSubscriptionInstrumentCashFlows,
  runStatefulSimulation,
  calculateLoanMonthlyInstallment,
  monthlyInterestRateFromAnnual,
  resolveLoanSchedule,
  simulateLoanAmortization,
  createLoanRepaymentPreview,
  walkLoanAmortizationCashSteps,
  remainingPrincipalAsOf,
  generateLoanInstrumentCashFlows,
  createLoanInstrumentBundle,
  evaluateGrossFeeAmount,
  evaluatePrepaymentExitFee,
  findEvaluablePrepaymentFee,
  buildPositionValueSeries,
  cashFlowTotalThrough,
  createDefaultItemValuationPolicy,
  mergePositionValueIntoCumulativeSeries,
  buildBuborAccumulation,
  buildMomChainIndex,
  buildMomChainIndexWithLocfProjection,
  buildRebasedSeries,
  buborFactorOnDay,
  buborObservationFrontier,
  cpiIndexOnDay,
  createDefaultConstantCurrencyRebasePolicy,
  lastIsoDayOfYearMonth,
  mergeRebasedOverlaysIntoCumulativeSeries,
  createInvestmentMaturityPreview,
  generateInvestmentInstrumentCashFlows,
  createInvestmentInstrumentBundle
} from './instruments'
export {
  DAMPED_HOLT_ALPHA,
  DAMPED_HOLT_BETA,
  DAMPED_HOLT_PHI,
  HORIZON_BLEND_LONG_MONTHS,
  HORIZON_BLEND_SHORT_MONTHS,
  MEAN_REVERSION_RHO_DEFAULT,
  estimateInflationSeries,
  mnbOutlookFromPublishedInflationReport
} from './inflation'
export type {
  LoanAmortizationCashStep,
  ItemValuationPolicy,
  PositionValueItemInput,
  PositionValueItemKind,
  PositionValuePoint,
  BuborAccumulationPoint,
  BuborFixingRow,
  ConstantCurrencyRebasePolicy,
  CpiIndexPoint,
  CumulativeTotalPoint,
  IndexOnDay,
  MomChainWithProjection,
  MomPctRow,
  RebasedPoint,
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
} from './instruments'
export type {
  DateRange,
  CashFlowDefinition,
  CalculationEngine,
  OneTimeCashFlowInput,
  RecurringCashFlowInput,
  CumulativePoint,
  BusinessDayConvention,
  SalaryCustomMonthlyRule,
  SalaryInstrumentInput,
  SubscriptionInstrumentInput,
  LoanInstrumentInput,
  LoanRepaymentPreview,
  InvestmentSubtype,
  InvestmentInstrumentInput,
  InvestmentMaturityPreview,
  SimulationEvent,
  SimulationStep,
  StatefulSimulationSpec
} from './interfaces'
export type { InstrumentType, GeneratedCashFlow, InstrumentBundle } from './models'
export { generateRecurringCashFlows, evaluateRecurring } from './recurring'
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
export {
  generateSalaryInstrumentCashFlows,
  generateSubscriptionInstrumentCashFlows,
  runStatefulSimulation,
  calculateLoanMonthlyInstallment,
  monthlyInterestRateFromAnnual,
  resolveLoanSchedule,
  simulateLoanAmortization,
  createLoanRepaymentPreview,
  walkLoanAmortizationCashSteps,
  remainingPrincipalAsOf,
  generateLoanInstrumentCashFlows,
  createLoanInstrumentBundle,
  buildPositionValueSeries,
  cashFlowTotalThrough,
  createDefaultItemValuationPolicy,
  mergePositionValueIntoCumulativeSeries,
  buildBuborAccumulation,
  buildMomChainIndex,
  buildMomChainIndexWithLocfProjection,
  buildRebasedSeries,
  buborFactorOnDay,
  buborObservationFrontier,
  cpiIndexOnDay,
  createDefaultConstantCurrencyRebasePolicy,
  lastIsoDayOfYearMonth,
  mergeRebasedOverlaysIntoCumulativeSeries,
  createInvestmentMaturityPreview,
  generateInvestmentInstrumentCashFlows,
  createInvestmentInstrumentBundle,
  DEFAULT_HOME_SAVINGS_DEPOSIT_INTEREST_ANNUAL_RATE_PCT,
  DEFAULT_HOME_SAVINGS_MAX_CONTRACT_AMOUNT,
  DEFAULT_HOME_SAVINGS_MIN_CONTRACT_AMOUNT,
  DEFAULT_HOME_SAVINGS_PREMIUM_TIERS,
  DEFAULT_HOME_SAVINGS_SAVINGS_RATE_PERMILLE,
  buildHomeSavingsAszfEbkmCashFlows,
  calculateEbkmFromHomeSavingsInstrument,
  calculateHomeSavingsDepositInterest,
  ceilToTenForint,
  createHomeSavingsInstrumentBundle,
  generateHomeSavingsInstrumentCashFlows,
  HOME_SAVINGS_KIUTALASI_PERIOD_CUTOVER_DATE,
  HOME_SAVINGS_KIUTALASI_PERIOD_MONTHS,
  HOME_SAVINGS_KIUTALASI_PERIOD_MONTHS_BEFORE_CUTOVER,
  HOME_SAVINGS_REGULAR_MONTHLY_DEPOSIT_DUE_BY_DAY,
  assertHomeSavingsRegularDepositDayOfMonth,
  assertStartDateInSaleWindow,
  buildHomeSavingsMonthlyDepositDates,
  resolveContractAmountFromMonthlyDeposit,
  resolveHomeSavingsDepositDayOfMonth,
  resolveHomeSavingsMaturityPayoutDate,
  resolveHomeSavingsPremiumRatePct,
  resolveHomeSavingsSchedule,
  resolveKiutalasiPeriodMonths,
  resolveKiutalasiPeriodMonthsForContractStart,
  resolveMonthlyDepositFromContractAmount
} from './instruments'
export type {
  HomeSavingsBundleInput,
  HomeSavingsInstrumentInput,
  HomeSavingsPremiumBand,
  HomeSavingsPremiumTiers,
  HomeSavingsSaleWindow,
  HomeSavingsScheduleSummary
} from './instruments'
export {
  parseFixedRateLoanProductSpecYaml,
  validateFixedRateLoanProductSpec,
  loadFixedRateLoanProductSpec,
  mapFixedRateLoanSpecInputsToLoanInstrumentInput,
  generateLoanInstrumentCashFlowsFromFixedRateProductSpec
} from './product_specs/fixed_rate_loan'
export {
  parseMortgageLoanProductSpecYaml,
  validateMortgageLoanProductSpec,
  loadMortgageLoanProductSpec,
  mapMortgageLoanSpecInputsToLoanInstrumentInput,
  calculateMortgageLoanFromProductSpec,
  calculateThmFromMonthlyRepayments,
  generateLoanInstrumentCashFlowsFromMortgageLoanProductSpec
} from './product_specs/mortgage_loan'
export type {
  MortgageLoanProductSpec,
  MortgageLoanSpecInputs,
  MortgageLoanEngineOutputs
} from './product_specs/mortgage_loan'
export {
  parseHomeSavingsProductSpecYaml,
  validateHomeSavingsProductSpec,
  loadHomeSavingsProductSpec,
  resolveHomeSavingsAccountFeeMonthly,
  resolveHomeSavingsContractAmount,
  resolveHomeSavingsOpeningFee,
  mapHomeSavingsSpecInputsToInstrumentInput,
  calculateHomeSavingsFromProductSpec,
  generateCashFlowsFromHomeSavingsProductSpec,
  resolvePremiumRateForTerm
} from './product_specs/home_savings'
export type {
  HomeSavingsOpeningFeeMode,
  HomeSavingsProductSpec,
  HomeSavingsSpecInputs,
  HomeSavingsEngineOutputs
} from './product_specs/home_savings'
export {
  DEFAULT_FIXED_RATE_LOAN_PRODUCT_SPEC_PATH,
  DEFAULT_PRODUCT_SCHEMA_PATH,
  MORTGAGE_LOAN_PRODUCT_SPEC_PATHS,
  HOME_SAVINGS_PRODUCT_SPEC_PATHS,
  loadFixedRateLoanProductSpecFromFiles,
  loadMortgageLoanProductSpecFromFiles,
  loadHomeSavingsProductSpecFromFiles
} from './product_specs/loader'
export type { MortgageLoanProductCode, HomeSavingsProductCode } from './product_specs/loader'
export {
  applyFeesAndDiscounts,
  evaluateGrossFeeAmount,
  evaluatePrepaymentExitFee,
  findEvaluablePrepaymentFee,
  DEFAULT_REPRESENTATIVE_EXCLUDED_FEE_NAMES
} from './instruments/loan_fees'
export { resolveMortgageCustomerRate } from './instruments/loan_subsidy'
export {
  yearFractionEqualMonths,
  yearFractionActualDays,
  netDrawdownWithUpfrontCosts,
  roundThmPercent,
  thmPresentValue,
  calculateThm,
  buildThmFlowsFromMonthly,
  computeThmPct,
  expandScheduleToMonthlyPayments
} from './instruments/thm'
export type {
  ThmCashFlow,
  ThmComputationInput,
  ThmComputationResult,
  ThmFlow,
  ThmCalculationResult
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
export type { EbkmCalculationResult, EbkmDatedFlow, EbkmLeg } from './instruments/ebkm'
export type { BmapRateOutputs, BmapSpecInputs } from './instruments/bmap'
export {
  deriveBmapRateOutputs,
  deriveBmapAccruedInterestAmount,
  generateBmapQuarterlyCouponFlows
} from './instruments/bmap'
export type { PmapRateOutputs, PmapSpecInputs } from './instruments/pmap'
export {
  derivePmapRateOutputs,
  derivePmapAccruedInterestAmount,
  generatePmapAnnualCouponFlows,
  generateCouponFlowsWithFrequency,
  PMAP_COUPON_FREQUENCY_MONTHS
} from './instruments/pmap'
export type { FixmapRateOutputs, FixmapSpecInputs } from './instruments/fixmap'
export {
  deriveFixmapRateOutputs,
  deriveFixmapAccruedInterestAmount,
  generateFixmapQuarterlyCouponFlows,
  generateFixmapAnnualCouponFlows,
  FIXMAP_COUPON_FREQUENCY_MONTHS
} from './instruments/fixmap'
export type { KtvRateOutputs, KtvSpecInputs } from './instruments/ktv'
export {
  deriveKtvRateOutputs,
  deriveKtvAccruedInterestAmount,
  deriveKtvPurchaseAmount,
  generateKtvAnnualCouponFlows
} from './instruments/ktv'
export type { MappRateOutputs, MappSpecInputs } from './instruments/mapp'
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
export type { BabaRateOutputs, BabaSpecInputs } from './instruments/baba'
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

function signedAmount(cashFlow: CashFlow): number {
  return cashFlow.direction === CashFlowDirection.Inflow ? cashFlow.amount : -cashFlow.amount
}

export function createOneTimeCashFlow(input: OneTimeCashFlowInput): CashFlow {
  const amount = Number(input.amount)
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error('Amount must be a non-negative finite number.')
  }

  return {
    date: input.date,
    amount,
    direction: input.direction,
    category: input.category ?? 'general',
    description: input.description
  }
}

export function calculateCumulativeSeries(
  cashFlows: ReadonlyArray<CashFlow>,
  startDate: string,
  endDate: string
): CumulativePoint[] {
  const filteredAndSorted = [...cashFlows]
    .filter((cashFlow) => cashFlow.date >= startDate && cashFlow.date <= endDate)
    .sort((a, b) => a.date.localeCompare(b.date))

  const series: CumulativePoint[] = []
  let runningTotal = 0

  for (const cashFlow of filteredAndSorted) {
    runningTotal += signedAmount(cashFlow)
    series.push({
      date: cashFlow.date,
      cumulativeTotal: runningTotal
    })
  }

  return series
}

export function createCalculationEngine(): CalculationEngine {
  return {
    summarizeCashFlows: () => []
  }
}
