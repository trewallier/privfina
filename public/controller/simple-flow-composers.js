/**
 * Simple-flow composers — one-time / recurring / salary / subscription /
 * fixed-rate loan boxes extracted from app-controller (ADR 0056 / ROADMAP §6t).
 * Factory returns grouped reset/startEdit/bind handlers. No domain math here.
 */
import {
  FIXED_RATE_LOAN_PRODUCT_SPEC,
  applyFixedRateLoanSpecToForm,
  mapFormDataToFixedRateLoanSpecInputs
} from './fixed-rate-loan-form.js'
import {
  calculateFixedRateLoanFromSpecInputs,
  mapFixedRateLoanSpecInputsToLegacyLoanBundleInput
} from './fixed-rate-loan-calculation-adapter.js'
import {
  FIXED_RATE_MORTGAGE_PRODUCT_SPEC,
  mapFormDataToFixedRateMortgageSpecInputs
} from './fixed-rate-mortgage-form.js'
import { mapFixedRateMortgageSpecInputsToLegacyLoanBundleInput } from './fixed-rate-mortgage-calculation-adapter.js'
import { createLoanPreviewSync, bindLoanPreviewEvents } from './previews.js'
import {
  formatMoneyAmount as formatMoneyAmountDefault,
  parseMoneyAmount
} from './money-format.js'
import { parseIsoDate, parseRecurringSchedule } from '../recurrence.js'
import { upsertFlowById } from '../flows.js'
import { findCommercialLoanProductById } from './commercial-loan-product-metadata.js'

function createSimpleFlowComposers({
  formatMoneyAmount = formatMoneyAmountDefault,
  createFlowId,
  getOneTimeFlows,
  setOneTimeFlows,
  getRecurringFlows,
  setRecurringFlows,
  getInstrumentBundles,
  upsertInstrumentBundle,
  openComposerBox,
  collapseComposerBoxes,
  notifySaved,
  rerender,
  extendDateRange,
  reportError,
  saveOneTimeFlows,
  saveRecurringFlows,
  generateSalaryInstrumentBundle,
  generateSubscriptionInstrumentBundle,
  generateLoanInstrumentBundle,
  createLoanRepaymentPreview,
  tryStartCommercialLoanEdit
} = {}) {
  const oneTimeForm = document.getElementById('cash-flow-form')
  const recurringForm = document.getElementById('recurring-form')
  const salaryForm = document.getElementById('salary-form')
  const subscriptionForm = document.getElementById('subscription-form')
  const loanForm = document.getElementById('loan-form')
  const oneTimeSubmitButton = document.getElementById('one-time-submit')
  const recurringSubmitButton = document.getElementById('recurring-submit')
  const salarySubmitButton = document.getElementById('salary-submit')
  const subscriptionSubmitButton = document.getElementById('subscription-submit')
  const loanSubmitButton = document.getElementById('loan-submit')
  const oneTimeCancelButton = document.getElementById('one-time-cancel-edit')
  const recurringCancelButton = document.getElementById('recurring-cancel-edit')
  const salaryCancelButton = document.getElementById('salary-cancel-edit')
  const subscriptionCancelButton = document.getElementById('subscription-cancel-edit')
  const loanCancelButton = document.getElementById('loan-cancel-edit')
  const loanBox = document.getElementById('loan-box')
  const loanVariantInput = document.getElementById('loan-variant')
  const salaryScheduleModeInput = document.getElementById('salary-schedule-mode')
  const salaryCronWrap = document.getElementById('salary-cron-wrap')
  const salaryCustomWrap = document.getElementById('salary-custom-wrap')
  const loanPrincipalInput = document.getElementById('loan-principal')
  const loanAnnualRateInput = document.getElementById('loan-annual-rate')
  const loanTermValueInput = document.getElementById('loan-term-value')
  const loanTermUnitInput = document.getElementById('loan-term-unit')
  const loanGracePeriodMonthsInput = document.getElementById('loan-grace-period-months')
  const loanCapitalizeInterestAtGraceEndInput = document.getElementById(
    'loan-capitalize-interest-at-grace-end'
  )
  const loanMonthlyPreviewInput = document.getElementById('loan-monthly-preview')
  const loanTotalRepaymentPreviewInput = document.getElementById('loan-total-repayment-preview')
  const loanTotalInterestPreviewInput = document.getElementById('loan-total-interest-preview')

  let editingOneTimeId = null
  let editingRecurringId = null
  let editingSalaryId = null
  let editingSubscriptionId = null
  let editingLoanId = null

  function applySalaryModeVisibility(mode) {
    const isCron = mode === 'cron-like'
    if (salaryCronWrap) {
      salaryCronWrap.hidden = !isCron
    }
    if (salaryCustomWrap) {
      salaryCustomWrap.hidden = isCron
    }
  }

  const syncLoanPreview = createLoanPreviewSync({
    principalInput: loanPrincipalInput,
    annualRateInput: loanAnnualRateInput,
    termValueInput: loanTermValueInput,
    termUnitInput: loanTermUnitInput,
    gracePeriodMonthsInput: loanGracePeriodMonthsInput,
    capitalizeInterestAtGraceEndInput: loanCapitalizeInterestAtGraceEndInput,
    monthlyPreviewInput: loanMonthlyPreviewInput,
    totalRepaymentPreviewInput: loanTotalRepaymentPreviewInput,
    totalInterestPreviewInput: loanTotalInterestPreviewInput,
    createLoanRepaymentPreview,
    calculateFixedRateLoanFromSpecInputs
  })

  function resetOneTimeForm() {
    editingOneTimeId = null
    oneTimeForm.reset()
    oneTimeForm.querySelector('#direction').value = 'inflow'
    oneTimeSubmitButton.textContent = 'Add Cash Flow'
    oneTimeCancelButton.hidden = true
  }

  function resetRecurringForm() {
    editingRecurringId = null
    recurringForm.reset()
    recurringForm.querySelector('#recurring-direction').value = 'inflow'
    recurringSubmitButton.textContent = 'Add Recurring Cash Flow'
    recurringCancelButton.hidden = true
  }

  function resetSalaryForm() {
    editingSalaryId = null
    salaryForm.reset()
    if (salaryScheduleModeInput) {
      salaryScheduleModeInput.value = 'custom-monthly-working-day'
      applySalaryModeVisibility('custom-monthly-working-day')
    }
    salarySubmitButton.textContent = 'Add Salary Instrument'
    salaryCancelButton.hidden = true
  }

  function resetSubscriptionForm() {
    editingSubscriptionId = null
    subscriptionForm.reset()
    subscriptionSubmitButton.textContent = 'Add Subscription Instrument'
    subscriptionCancelButton.hidden = true
  }

  function resetLoanForm() {
    editingLoanId = null
    loanForm.reset()
    if (loanVariantInput) {
      loanVariantInput.value = 'fixed-rate-standard'
    }
    loanSubmitButton.textContent = 'Add Loan Instrument'
    loanCancelButton.hidden = true
    syncLoanPreview()
  }

  function resetAll() {
    resetOneTimeForm()
    resetRecurringForm()
    resetSalaryForm()
    resetSubscriptionForm()
    resetLoanForm()
  }

  function startOneTimeEdit(id) {
    const target = (getOneTimeFlows?.() || []).find((flow) => flow.id === id)
    if (!target) {
      return
    }

    editingOneTimeId = id
    oneTimeForm.querySelector('#date').value = target.date
    oneTimeForm.querySelector('#amount').value = formatMoneyAmount(target.amount)
    oneTimeForm.querySelector('#direction').value = target.direction
    oneTimeForm.querySelector('#category').value = target.category || 'general'
    oneTimeSubmitButton.textContent = 'Save Cash Flow'
    oneTimeCancelButton.hidden = false
    openComposerBox?.('one-time')
  }

  function startRecurringEdit(id) {
    const target = (getRecurringFlows?.() || []).find((flow) => flow.id === id)
    if (!target) {
      return
    }

    editingRecurringId = id
    recurringForm.querySelector('#period').value = target.period
    recurringForm.querySelector('#start-date').value = target.startDate
    recurringForm.querySelector('#end-date').value = target.endDate || ''
    recurringForm.querySelector('#occurrences').value =
      target.occurrences !== undefined ? String(target.occurrences) : ''
    recurringForm.querySelector('#recurring-amount').value = formatMoneyAmount(target.amount)
    recurringForm.querySelector('#recurring-direction').value = target.direction
    recurringForm.querySelector('#recurring-category').value = target.category || 'general'
    recurringSubmitButton.textContent = 'Save Recurring Cash Flow'
    recurringCancelButton.hidden = false
    openComposerBox?.('recurring')
  }

  function startSalaryEdit(id) {
    const bundle = (getInstrumentBundles?.() || []).find(
      (entry) => entry.id === id && entry.instrumentType === 'salary'
    )
    if (!bundle) {
      return
    }

    const config = bundle.config || {}
    editingSalaryId = id
    salaryForm.querySelector('#salary-label').value = bundle.label || 'Salary'
    salaryForm.querySelector('#salary-start-date').value = config.startDate || ''
    salaryForm.querySelector('#salary-end-date').value = config.endDate || ''
    salaryForm.querySelector('#salary-occurrences').value =
      config.occurrences !== undefined ? String(config.occurrences) : ''
    salaryForm.querySelector('#salary-amount').value =
      config.amount !== undefined ? formatMoneyAmount(config.amount) : ''
    salaryForm.querySelector('#salary-category').value = config.category || 'salary'
    salaryForm.querySelector('#salary-description').value = config.description || ''
    salaryForm.querySelector('#salary-schedule-mode').value =
      config.scheduleMode || 'custom-monthly-working-day'
    salaryForm.querySelector('#salary-cron-period').value = config.cronPeriod || ''
    salaryForm.querySelector('#salary-target-day').value =
      config.targetDayOfMonth !== undefined ? String(config.targetDayOfMonth) : '10'
    salaryForm.querySelector('#salary-business-day-convention').value =
      config.businessDayConvention || 'preceding'
    salaryForm.querySelector('#salary-holidays').value = Array.isArray(config.holidays)
      ? config.holidays.join(', ')
      : ''

    applySalaryModeVisibility(config.scheduleMode || 'custom-monthly-working-day')
    salarySubmitButton.textContent = 'Save Salary Instrument'
    salaryCancelButton.hidden = false
    openComposerBox?.('salary')
  }

  function startSubscriptionEdit(id) {
    const bundle = (getInstrumentBundles?.() || []).find(
      (entry) => entry.id === id && entry.instrumentType === 'subscription'
    )
    if (!bundle) {
      return
    }

    const config = bundle.config || {}
    editingSubscriptionId = id
    subscriptionForm.querySelector('#subscription-label').value = bundle.label || 'Subscription'
    subscriptionForm.querySelector('#subscription-period').value = config.period || ''
    subscriptionForm.querySelector('#subscription-start-date').value = config.startDate || ''
    subscriptionForm.querySelector('#subscription-end-date').value = config.endDate || ''
    subscriptionForm.querySelector('#subscription-occurrences').value =
      config.occurrences !== undefined ? String(config.occurrences) : ''
    subscriptionForm.querySelector('#subscription-amount').value =
      config.amount !== undefined ? formatMoneyAmount(config.amount) : ''
    subscriptionForm.querySelector('#subscription-category').value =
      config.category || 'subscription'
    subscriptionForm.querySelector('#subscription-description').value = config.description || ''

    subscriptionSubmitButton.textContent = 'Save Subscription Instrument'
    subscriptionCancelButton.hidden = false
    openComposerBox?.('subscription')
  }

  function startSimplifiedLoanEdit(id) {
    const bundle = (getInstrumentBundles?.() || []).find(
      (entry) => entry.id === id && entry.instrumentType === 'loan'
    )
    if (!bundle) {
      return false
    }

    const config = bundle.config || {}
    const isMortgage = bundle.productId === FIXED_RATE_MORTGAGE_PRODUCT_SPEC.id
    editingLoanId = id
    if (loanVariantInput) {
      loanVariantInput.value = isMortgage ? 'fixed-rate-mortgage' : 'fixed-rate-standard'
    }
    loanForm.querySelector('#loan-label').value =
      bundle.label ||
      (isMortgage
        ? FIXED_RATE_MORTGAGE_PRODUCT_SPEC.ui.formTitle
        : FIXED_RATE_LOAN_PRODUCT_SPEC.ui.formTitle)
    loanForm.querySelector('#loan-start-date').value = config.startDate || ''
    loanForm.querySelector('#loan-principal').value =
      config.principal !== undefined ? formatMoneyAmount(config.principal) : ''
    loanForm.querySelector('#loan-annual-rate').value =
      config.annualRate !== undefined ? String(Number(config.annualRate) * 100) : ''
    loanForm.querySelector('#loan-term-value').value =
      config.termValue !== undefined
        ? String(config.termValue)
        : config.termMonths !== undefined && config.termMonths % 12 === 0
          ? String(config.termMonths / 12)
          : config.termMonths !== undefined
            ? String(config.termMonths)
            : ''
    loanForm.querySelector('#loan-term-unit').value =
      config.termUnit ||
      (config.termMonths && config.termMonths % 12 === 0 ? 'years' : 'months')
    loanForm.querySelector('#loan-repayment-day').value =
      config.repaymentDayOfMonth !== undefined ? String(config.repaymentDayOfMonth) : '1'
    loanForm.querySelector('#loan-category').value = config.category || 'loan'
    loanForm.querySelector('#loan-description').value = config.description || ''
    loanForm.querySelector('#loan-include-disbursement').checked =
      config.includeDisbursement !== false
    loanForm.querySelector('#loan-grace-period-months').value =
      config.gracePeriodMonths !== undefined ? String(config.gracePeriodMonths) : '0'
    loanForm.querySelector('#loan-capitalize-interest-at-grace-end').checked = Boolean(
      config.capitalizeInterestAtGraceEnd
    )

    loanSubmitButton.textContent = 'Save Loan Instrument'
    loanCancelButton.hidden = false
    syncLoanPreview()
    openComposerBox?.('loan')
    return true
  }

  function startLoanEdit(id) {
    const bundle = (getInstrumentBundles?.() || []).find(
      (entry) => entry.id === id && entry.instrumentType === 'loan'
    )
    if (!bundle) {
      return false
    }

    // Preserve master dispatch: commercial only when productId matches a commercial
    // product. Do not fall through to simplified on commercial edit failure, and do
    // not open commercial solely via config.commercialProductCode.
    if (findCommercialLoanProductById(bundle.productId)) {
      tryStartCommercialLoanEdit?.(id)
      return true
    }

    return startSimplifiedLoanEdit(id)
  }

  function bindEvents() {
    if (salaryScheduleModeInput) {
      salaryScheduleModeInput.addEventListener('change', () => {
        applySalaryModeVisibility(salaryScheduleModeInput.value)
      })
    }

    bindLoanPreviewEvents({
      principalInput: loanPrincipalInput,
      annualRateInput: loanAnnualRateInput,
      termValueInput: loanTermValueInput,
      termUnitInput: loanTermUnitInput,
      gracePeriodMonthsInput: loanGracePeriodMonthsInput,
      capitalizeInterestAtGraceEndInput: loanCapitalizeInterestAtGraceEndInput,
      syncLoanPreview
    })

    oneTimeForm.addEventListener('submit', (event) => {
      event.preventDefault()

      const formData = new FormData(oneTimeForm)
      const amount = parseMoneyAmount(formData.get('amount'))
      const date = String(formData.get('date') || '')
      const direction = String(formData.get('direction') || 'inflow')
      const category = String(formData.get('category') || '').trim() || 'general'

      if (!date || !Number.isFinite(amount) || amount < 0) {
        return
      }

      const oneTimeFlow = {
        id: editingOneTimeId || createFlowId('one'),
        date,
        amount,
        direction,
        category
      }

      const nextOneTime = upsertFlowById(getOneTimeFlows?.() || [], oneTimeFlow)
      setOneTimeFlows?.(nextOneTime)
      saveOneTimeFlows?.(nextOneTime)
      extendDateRange?.(date, date)

      resetOneTimeForm()
      collapseComposerBoxes?.()
      notifySaved?.('One-time cash flow saved.')
      rerender?.()
    })

    recurringForm.addEventListener('submit', (event) => {
      event.preventDefault()

      const formData = new FormData(recurringForm)
      const period = String(formData.get('period') || '').trim()
      const startDate = String(formData.get('startDate') || '')
      const endDate = String(formData.get('endDate') || '').trim()
      const occurrencesRaw = String(formData.get('occurrences') || '').trim()
      const amount = parseMoneyAmount(formData.get('amount'))
      const direction = String(formData.get('direction') || 'inflow')
      const category = String(formData.get('category') || '').trim() || 'general'

      const hasEndDate = endDate.length > 0
      const hasOccurrences = occurrencesRaw.length > 0
      if (!hasEndDate && !hasOccurrences) {
        return
      }

      const occurrences = hasOccurrences ? Number(occurrencesRaw) : undefined
      if (hasOccurrences && (!Number.isInteger(occurrences) || occurrences <= 0)) {
        return
      }

      if (!startDate || !period || !Number.isFinite(amount) || amount < 0) {
        return
      }

      try {
        parseRecurringSchedule(period)
        const parsedStart = parseIsoDate(startDate)
        if (hasEndDate) {
          const parsedEnd = parseIsoDate(endDate)
          if (parsedEnd.getTime() < parsedStart.getTime()) {
            return
          }
        }
      } catch {
        return
      }

      const recurringFlow = {
        id: editingRecurringId || createFlowId('recurring'),
        period,
        startDate,
        endDate: hasEndDate ? endDate : undefined,
        occurrences,
        amount,
        direction,
        category
      }

      const nextRecurring = upsertFlowById(getRecurringFlows?.() || [], recurringFlow)
      setRecurringFlows?.(nextRecurring)
      saveRecurringFlows?.(nextRecurring)
      extendDateRange?.(startDate, endDate || startDate)

      resetRecurringForm()
      collapseComposerBoxes?.()
      notifySaved?.('Recurring cash flow saved.')
      rerender?.()
    })

    salaryForm.addEventListener('submit', (event) => {
      event.preventDefault()

      try {
        const formData = new FormData(salaryForm)
        const instrumentBundles = getInstrumentBundles?.() || []
        const bundle = generateSalaryInstrumentBundle({
          id: editingSalaryId || undefined,
          label: String(formData.get('label') || '').trim() || 'Salary',
          startDate: String(formData.get('startDate') || '').trim(),
          endDate: String(formData.get('endDate') || '').trim() || undefined,
          occurrences: String(formData.get('occurrences') || '').trim(),
          amount: parseMoneyAmount(formData.get('amount')),
          category: String(formData.get('category') || '').trim() || 'salary',
          description: String(formData.get('description') || '').trim() || undefined,
          scheduleMode: String(formData.get('scheduleMode') || 'custom-monthly-working-day'),
          cronPeriod: String(formData.get('cronPeriod') || '').trim(),
          targetDayOfMonth: Number(formData.get('targetDayOfMonth') || 10),
          businessDayConvention: String(formData.get('businessDayConvention') || 'preceding'),
          holidaysRaw: String(formData.get('holidays') || '').trim(),
          createdAt: editingSalaryId
            ? instrumentBundles.find((entry) => entry.id === editingSalaryId)?.createdAt
            : undefined
        })

        if (!bundle || !bundle.generatedFlows.length) {
          return
        }

        upsertInstrumentBundle?.(bundle)

        const firstDate = bundle.generatedFlows[0].date
        const lastDate = bundle.generatedFlows[bundle.generatedFlows.length - 1].date
        extendDateRange?.(firstDate, lastDate)

        resetSalaryForm()
        collapseComposerBoxes?.()
        notifySaved?.('Salary instrument saved.')
        rerender?.()
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to save salary instrument.'
        reportError?.(message)
      }
    })

    subscriptionForm.addEventListener('submit', (event) => {
      event.preventDefault()

      try {
        const formData = new FormData(subscriptionForm)
        const instrumentBundles = getInstrumentBundles?.() || []
        const bundle = generateSubscriptionInstrumentBundle({
          id: editingSubscriptionId || undefined,
          label: String(formData.get('label') || '').trim() || 'Subscription',
          period: String(formData.get('period') || '').trim(),
          startDate: String(formData.get('startDate') || '').trim(),
          endDate: String(formData.get('endDate') || '').trim() || undefined,
          occurrences: String(formData.get('occurrences') || '').trim(),
          amount: parseMoneyAmount(formData.get('amount')),
          category: String(formData.get('category') || '').trim() || 'subscription',
          description: String(formData.get('description') || '').trim() || undefined,
          createdAt: editingSubscriptionId
            ? instrumentBundles.find((entry) => entry.id === editingSubscriptionId)?.createdAt
            : undefined
        })

        if (!bundle || !bundle.generatedFlows.length) {
          return
        }

        upsertInstrumentBundle?.(bundle)

        const firstDate = bundle.generatedFlows[0].date
        const lastDate = bundle.generatedFlows[bundle.generatedFlows.length - 1].date
        extendDateRange?.(firstDate, lastDate)

        resetSubscriptionForm()
        collapseComposerBoxes?.()
        notifySaved?.('Subscription instrument saved.')
        rerender?.()
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to save subscription instrument.'
        reportError?.(message)
      }
    })

    oneTimeCancelButton.addEventListener('click', () => {
      resetOneTimeForm()
      collapseComposerBoxes?.()
    })

    recurringCancelButton.addEventListener('click', () => {
      resetRecurringForm()
      collapseComposerBoxes?.()
    })

    salaryCancelButton.addEventListener('click', () => {
      resetSalaryForm()
      collapseComposerBoxes?.()
    })

    subscriptionCancelButton.addEventListener('click', () => {
      resetSubscriptionForm()
      collapseComposerBoxes?.()
    })

    loanCancelButton.addEventListener('click', () => {
      resetLoanForm()
      collapseComposerBoxes?.()
    })

    loanForm.addEventListener('submit', (event) => {
      event.preventDefault()

      try {
        const formData = new FormData(loanForm)
        const variant = String(formData.get('loanVariant') || 'fixed-rate-standard')
        const submittedTermUnit =
          String(formData.get('termUnit') || 'months').trim().toLowerCase() === 'years'
            ? 'years'
            : 'months'
        const submittedTermValue = Number(formData.get('termValue'))
        const instrumentBundles = getInstrumentBundles?.() || []
        const extrasBase = {
          id: editingLoanId || undefined,
          repaymentDayOfMonth: Number(formData.get('repaymentDayOfMonth')),
          includeDisbursement: formData.get('includeDisbursement') === 'on',
          category: String(formData.get('category') || '').trim() || 'loan',
          description: String(formData.get('description') || '').trim() || undefined,
          createdAt: editingLoanId
            ? instrumentBundles.find((entry) => entry.id === editingLoanId)?.createdAt
            : undefined
        }

        let bundle
        if (variant === 'fixed-rate-mortgage') {
          const mortgageInputs = mapFormDataToFixedRateMortgageSpecInputs(formData)
          const termMonths =
            submittedTermUnit === 'years' ? submittedTermValue * 12 : submittedTermValue
          const gracePeriodMonths = Number(formData.get('gracePeriodMonths') || 0)
          const capitalizeInterestAtGraceEnd =
            gracePeriodMonths > 0 && formData.get('capitalizeInterestAtGraceEnd') === 'on'
          bundle = generateLoanInstrumentBundle(
            mapFixedRateMortgageSpecInputsToLegacyLoanBundleInput(
              {
                ...mortgageInputs,
                termMonths,
                gracePeriodMonths,
                capitalizeInterestAtGraceEnd
              },
              {
                ...extrasBase,
                label:
                  String(formData.get('label') || '').trim() ||
                  FIXED_RATE_MORTGAGE_PRODUCT_SPEC.ui.formTitle
              }
            )
          )
        } else {
          const specInputs = mapFormDataToFixedRateLoanSpecInputs(formData)
          bundle = generateLoanInstrumentBundle(
            mapFixedRateLoanSpecInputsToLegacyLoanBundleInput(specInputs, {
              ...extrasBase,
              label:
                String(formData.get('label') || '').trim() ||
                FIXED_RATE_LOAN_PRODUCT_SPEC.ui.formTitle,
              gracePeriodMonths: specInputs.gracePeriodMonths,
              capitalizeInterestAtGraceEnd: specInputs.capitalizeInterestAtGraceEnd,
              termValue: submittedTermValue,
              termUnit: submittedTermUnit
            })
          )
        }

        if (!bundle || !bundle.generatedFlows.length) {
          return
        }

        upsertInstrumentBundle?.(bundle)

        const firstDate = bundle.generatedFlows[0].date
        const lastDate = bundle.generatedFlows[bundle.generatedFlows.length - 1].date
        extendDateRange?.(firstDate, lastDate)

        resetLoanForm()
        collapseComposerBoxes?.()
        notifySaved?.('Loan instrument saved.')
        rerender?.()
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Failed to save loan instrument.'
        reportError?.(message)
      }
    })
  }

  function initialize() {
    applyFixedRateLoanSpecToForm({ loanForm, loanBox })
    bindEvents()
    applySalaryModeVisibility(
      salaryScheduleModeInput ? salaryScheduleModeInput.value : 'custom-monthly-working-day'
    )
    syncLoanPreview()
  }

  return {
    initialize,
    resetAll,
    resetOneTimeForm,
    resetRecurringForm,
    resetSalaryForm,
    resetSubscriptionForm,
    resetLoanForm,
    startOneTimeEdit,
    startRecurringEdit,
    startSalaryEdit,
    startSubscriptionEdit,
    startLoanEdit,
    isEditingOneTime: (id) => editingOneTimeId === id,
    isEditingRecurring: (id) => editingRecurringId === id,
    isEditingSalary: (id) => editingSalaryId === id,
    isEditingSubscription: (id) => editingSubscriptionId === id,
    isEditingLoan: (id) => editingLoanId === id,
    getLoanForm: () => loanForm,
    getRequiredElements: () => ({
      oneTimeForm,
      recurringForm,
      salaryForm,
      subscriptionForm,
      loanForm,
      oneTimeSubmitButton,
      recurringSubmitButton,
      salarySubmitButton,
      subscriptionSubmitButton,
      loanSubmitButton,
      oneTimeCancelButton,
      recurringCancelButton,
      salaryCancelButton,
      subscriptionCancelButton,
      loanCancelButton
    })
  }
}

export { createSimpleFlowComposers }
