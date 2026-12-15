/**
 * Commercial loan composer host — UI orchestration extracted from
 * app-controller (ADR 0056 / ROADMAP §6t). No domain math here;
 * adapters + instruments.js own calculation.
 */
import {
  buildCommercialLoanProductOptions,
  findCommercialLoanProduct,
  findCommercialLoanProductById
} from './commercial-loan-product-metadata.js'
import {
  applyCommercialLoanProductSelection,
  mapFormDataToCommercialLoanSpecInputs
} from './commercial-loan-form.js'
import {
  calculateCommercialLoanFromSpecInputs,
  mapCommercialLoanSpecInputsToLegacyLoanBundleInput
} from './commercial-loan-calculation-adapter.js'
import { createLoanPreviewSync, bindLoanPreviewEvents } from './previews.js'
import { formatMoneyAmount as formatMoneyAmountDefault } from './money-format.js'

function createCommercialLoanComposerHost({
  formatMoneyAmount = formatMoneyAmountDefault,
  getInstrumentBundles,
  upsertInstrumentBundle,
  openComposerBox,
  collapseComposerBoxes,
  notifySaved,
  rerender,
  extendDateRange,
  reportError,
  generateLoanInstrumentBundle,
  createLoanRepaymentPreview
} = {}) {
  const form = document.getElementById('commercial-loan-form')
  const productInput = document.getElementById('commercial-loan-product')
  const submitButton = document.getElementById('commercial-loan-submit')
  const cancelButton = document.getElementById('commercial-loan-cancel-edit')
  const eligibilityHint = document.getElementById('commercial-loan-eligibility-hint')
  const discountHint = document.getElementById('commercial-loan-discount-hint')
  const postSubsidyInfo = document.getElementById('commercial-loan-post-subsidy-info')
  const commercialNote = document.getElementById('commercial-loan-commercial-note')
  const principalInput = document.getElementById('commercial-loan-principal')
  const annualRateInput = document.getElementById('commercial-loan-annual-rate')
  const termMonthsInput = document.getElementById('commercial-loan-term-months')
  const gracePeriodMonthsInput = document.getElementById('commercial-loan-grace-period-months')
  const monthlyPreviewInput = document.getElementById('commercial-loan-monthly-preview')
  const totalRepaymentPreviewInput = document.getElementById(
    'commercial-loan-total-repayment-preview'
  )
  const totalInterestPreviewInput = document.getElementById(
    'commercial-loan-total-interest-preview'
  )
  const feesPreviewInput = document.getElementById('commercial-loan-fees-preview')
  const thmPreviewInput = document.getElementById('commercial-loan-thm-preview')

  let editingId = null

  function readCommercialLoanPackagingFromForm() {
    if (!form) {
      return { activeDiscountNames: [], includeOptionalFeeNames: [] }
    }
    const activeDiscountNames = [
      ...form.querySelectorAll('input[name="activeDiscountNames"]:checked')
    ].map((input) => input.value)
    const includeOptionalFeeNames = [
      ...form.querySelectorAll('input[name="includeOptionalFeeNames"]:checked')
    ].map((input) => input.value)
    return { activeDiscountNames, includeOptionalFeeNames }
  }

  function syncProductUi({
    forceDefaults = false,
    activeDiscountNames,
    includeOptionalFeeNames
  } = {}) {
    if (!form || !productInput) {
      return
    }

    applyCommercialLoanProductSelection({
      form,
      productCode: productInput.value,
      eligibilityElement: eligibilityHint,
      discountElement: discountHint,
      postSubsidyElement: postSubsidyInfo,
      commercialNoteElement: commercialNote,
      forceDefaults,
      activeDiscountNames,
      includeOptionalFeeNames
    })
  }

  const syncPreview = createLoanPreviewSync({
    principalInput,
    annualRateInput,
    termValueInput: termMonthsInput,
    termUnitInput: { value: 'months' },
    gracePeriodMonthsInput,
    capitalizeInterestAtGraceEndInput: { checked: false },
    productCodeInput: productInput,
    monthlyPreviewInput,
    totalRepaymentPreviewInput,
    totalInterestPreviewInput,
    feesPreviewInput,
    thmPreviewInput,
    readCommercialPackaging: readCommercialLoanPackagingFromForm,
    createLoanRepaymentPreview,
    calculateFixedRateLoanFromSpecInputs: calculateCommercialLoanFromSpecInputs
  })

  function bootstrapProductPicker() {
    if (!productInput) {
      return
    }

    buildCommercialLoanProductOptions().forEach((option) => {
      const element = document.createElement('option')
      element.value = option.value
      element.textContent = option.label
      productInput.appendChild(element)
    })
    if (!productInput.value && productInput.options.length > 0) {
      productInput.value = productInput.options[0].value
    }
  }

  function resetForm() {
    editingId = null
    if (form) {
      form.reset()
    }
    if (productInput && productInput.options.length > 0) {
      productInput.value = productInput.options[0].value
    }
    if (submitButton) {
      submitButton.textContent = 'Add Commercial Loan'
    }
    if (cancelButton) {
      cancelButton.hidden = true
    }
    syncProductUi({ forceDefaults: true })
    syncPreview()
  }

  function startEdit(id) {
    const instrumentBundles = getInstrumentBundles?.() || []
    const bundle = instrumentBundles.find(
      (entry) => entry.id === id && entry.instrumentType === 'loan'
    )
    if (!bundle || !form) {
      return false
    }

    const config = bundle.config || {}
    const product =
      findCommercialLoanProductById(bundle.productId) ||
      findCommercialLoanProduct(config.commercialProductCode)
    if (!product) {
      return false
    }

    editingId = id
    productInput.value = product.productCode
    form.querySelector('#commercial-loan-label').value = bundle.label || product.displayName
    form.querySelector('#commercial-loan-start-date').value = config.startDate || ''
    form.querySelector('#commercial-loan-principal').value =
      config.principal !== undefined ? formatMoneyAmount(config.principal) : ''
    form.querySelector('#commercial-loan-annual-rate').value =
      config.baseAnnualInterestRatePct !== undefined
        ? String(config.baseAnnualInterestRatePct)
        : config.annualRate !== undefined
          ? String(Number(config.annualRate) * 100)
          : ''
    form.querySelector('#commercial-loan-term-months').value =
      config.termValue !== undefined
        ? String(config.termValue)
        : config.termMonths !== undefined
          ? String(config.termMonths)
          : String(product.defaultTermMonths)
    form.querySelector('#commercial-loan-grace-period-months').value =
      config.gracePeriodMonths !== undefined
        ? String(config.gracePeriodMonths)
        : String(product.defaultGracePeriodMonths)
    form.querySelector('#commercial-loan-repayment-day').value =
      config.repaymentDayOfMonth !== undefined ? String(config.repaymentDayOfMonth) : '1'
    form.querySelector('#commercial-loan-category').value = config.category || 'loan'
    form.querySelector('#commercial-loan-description').value = config.description || ''
    form.querySelector('#commercial-loan-include-disbursement').checked =
      config.includeDisbursement !== false

    syncProductUi({
      forceDefaults: false,
      activeDiscountNames: Array.isArray(config.activeDiscountNames)
        ? config.activeDiscountNames
        : undefined,
      includeOptionalFeeNames: Array.isArray(config.includeOptionalFeeNames)
        ? config.includeOptionalFeeNames
        : undefined
    })
    const purposeSelect = form.querySelector('#commercial-loan-purpose')
    if (purposeSelect && config.loanPurpose) {
      purposeSelect.value = config.loanPurpose
    }

    if (submitButton) {
      submitButton.textContent = 'Save Commercial Loan'
    }
    if (cancelButton) {
      cancelButton.hidden = false
    }
    syncPreview()
    openComposerBox?.('commercial-loan')
    return true
  }

  function handleSubmit(event) {
    event.preventDefault()

    try {
      const formData = new FormData(form)
      const productCode = String(formData.get('productCode') || '').trim()
      const product = findCommercialLoanProduct(productCode)
      if (!product) {
        throw new Error('Select a commercial mortgage product.')
      }

      const instrumentBundles = getInstrumentBundles?.() || []
      const specInputs = mapFormDataToCommercialLoanSpecInputs(formData, product)
      const bundle = generateLoanInstrumentBundle(
        mapCommercialLoanSpecInputsToLegacyLoanBundleInput(specInputs, {
          id: editingId || undefined,
          label: String(formData.get('label') || '').trim() || product.displayName,
          repaymentDayOfMonth: Number(formData.get('repaymentDayOfMonth')),
          includeDisbursement: formData.get('includeDisbursement') === 'on',
          category: String(formData.get('category') || '').trim() || 'loan',
          description: String(formData.get('description') || '').trim() || undefined,
          createdAt: editingId
            ? instrumentBundles.find((entry) => entry.id === editingId)?.createdAt
            : undefined
        })
      )

      if (!bundle || !bundle.generatedFlows.length) {
        return
      }

      upsertInstrumentBundle?.(bundle)

      const firstDate = bundle.generatedFlows[0].date
      const lastDate = bundle.generatedFlows[bundle.generatedFlows.length - 1].date
      extendDateRange?.(firstDate, lastDate)

      resetForm()
      collapseComposerBoxes?.()
      notifySaved?.('Commercial loan saved.')
      rerender?.()
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to save commercial loan instrument.'
      reportError?.(message)
    }
  }

  function bindEvents() {
    bindLoanPreviewEvents({
      principalInput,
      annualRateInput,
      termValueInput: termMonthsInput,
      termUnitInput: null,
      gracePeriodMonthsInput,
      capitalizeInterestAtGraceEndInput: null,
      syncLoanPreview: syncPreview
    })
    if (productInput) {
      productInput.addEventListener('change', () => {
        syncProductUi({ forceDefaults: true })
        syncPreview()
      })
    }
    if (form) {
      form.addEventListener('change', (event) => {
        const target = event.target
        if (
          target &&
          (target.name === 'activeDiscountNames' || target.name === 'includeOptionalFeeNames')
        ) {
          syncPreview()
        }
      })
      form.addEventListener('submit', handleSubmit)
    }
    if (cancelButton) {
      cancelButton.addEventListener('click', () => {
        resetForm()
        collapseComposerBoxes?.()
      })
    }
  }

  function initialize() {
    bootstrapProductPicker()
    bindEvents()
    syncProductUi({ forceDefaults: true })
    syncPreview()
  }

  return {
    initialize,
    syncProductUi,
    syncPreview,
    resetForm,
    startEdit,
    getEditingId: () => editingId,
    isEditing: (id) => editingId === id,
    getForm: () => form
  }
}

export { createCommercialLoanComposerHost }
