/**
 * Simplified investment (generic-bond) composer host — UI orchestration
 * extracted from app-controller (ADR 0056 / ROADMAP §6t). Owns subtype UI,
 * shared field-help popup, preview, and submit/edit/reset. No domain math here.
 */
import { createInvestmentPreviewSync } from './previews.js'
import { buildGenericBondSubtypeUiConfig } from './generic-bond-presentation.js'
import {
  applyFieldChrome,
  setFormStatus,
  clearFieldValidity,
  applyInvestmentFieldValidity
} from './field-chrome.js'
import {
  formatMoneyAmount as formatMoneyAmountDefault,
  parseMoneyAmount
} from './money-format.js'

const INVESTMENT_FAMILY_TITLE = 'Simplified Investment'

const GENERIC_BOND_SUBTYPE_OPTIONS = [
  { value: 'regular-bond', label: 'Regular bond' },
  { value: 'discount-bond', label: 'Discount bond' },
  { value: 'inflation-linked-bond', label: 'Inflation-linked bond' },
  { value: 'custom-bond', label: 'Custom bond' }
]

function createSimplifiedInvestmentComposerHost({
  formatMoneyAmount = formatMoneyAmountDefault,
  getInstrumentBundles,
  upsertInstrumentBundle,
  openComposerBox,
  collapseComposerBoxes,
  notifySaved,
  rerender,
  extendDateRange,
  createInvestmentMaturityPreview,
  generateInvestmentInstrumentBundle,
  tryStartCommercialEdit
} = {}) {
  const form = document.getElementById('investment-form')
  const box = document.getElementById('investment-box')
  const submitButton = document.getElementById('investment-submit')
  const cancelButton = document.getElementById('investment-cancel-edit')
  const formStatus = document.getElementById('investment-form-status')
  const genericCoreRow = document.getElementById('investment-generic-core-row')
  const genericSecondaryRow = document.getElementById('investment-generic-secondary-row')
  const previewRow = document.getElementById('investment-preview-row')
  const principalWrap = document.getElementById('investment-principal-wrap')
  const purchasePriceWrap = document.getElementById('investment-purchase-price-wrap')
  const annualRateWrap = document.getElementById('investment-annual-rate-wrap')
  const subtypeInput = document.getElementById('investment-subtype')
  const issueDateInput = document.getElementById('investment-issue-date')
  const transactionDateInput = document.getElementById('investment-transaction-date')
  const dueDateInput = document.getElementById('investment-due-date')
  const principalInput = document.getElementById('investment-principal')
  const purchasePriceInput = document.getElementById('investment-purchase-price')
  const annualRateInput = document.getElementById('investment-annual-rate')
  const spreadRateInput = document.getElementById('investment-spread-rate')
  const yearlyInflationInput = document.getElementById('investment-yearly-inflation')
  const saleDateInput = document.getElementById('investment-sale-date')
  const saleValueInput = document.getElementById('investment-sale-value')
  const couponPeriodInput = document.getElementById('investment-coupon-period')
  const purchasePreviewInput = document.getElementById('investment-purchase-preview')
  const maturityPreviewInput = document.getElementById('investment-maturity-preview')
  const gainPreviewInput = document.getElementById('investment-gain-preview')
  const discountYieldPreviewInput = document.getElementById('investment-discount-yield-preview')
  const discountCurrentValuePreviewInput = document.getElementById(
    'investment-discount-current-value-preview'
  )
  const inflationSchedulePreviewInput = document.getElementById(
    'investment-inflation-schedule-preview'
  )
  const issueDateWrap = document.getElementById('investment-issue-date-wrap')
  const transactionDateWrap = document.getElementById('investment-transaction-date-wrap')
  const dueDateWrap = document.getElementById('investment-due-date-wrap')
  const spreadRateWrap = document.getElementById('investment-spread-rate-wrap')
  const yearlyInflationWrap = document.getElementById('investment-yearly-inflation-wrap')
  const couponPeriodWrap = document.getElementById('investment-coupon-period-wrap')
  const saleDateWrap = document.getElementById('investment-sale-date-wrap')
  const saleValueWrap = document.getElementById('investment-sale-value-wrap')
  const discountYieldWrap = document.getElementById('investment-discount-yield-wrap')
  const discountCurrentValueWrap = document.getElementById(
    'investment-discount-current-value-wrap'
  )
  const inflationScheduleWrap = document.getElementById('investment-inflation-schedule-wrap')
  const infoPopup = document.getElementById('investment-info-popup')
  const infoPopupTitle = document.getElementById('investment-info-popup-title')
  const infoPopupText = document.getElementById('investment-info-popup-text')
  const infoPopupClose = document.getElementById('investment-info-popup-close')

  const investmentSubtypeUiConfig = {
    ...buildGenericBondSubtypeUiConfig()
  }

  let editingId = null
  let activeInfoTrigger = null

  function setInvestmentFormStatus(message, level = 'info') {
    setFormStatus(formStatus, message, level)
  }

  function clearInvestmentFormErrors() {
    clearFieldValidity(form)
    setInvestmentFormStatus('', 'info')
  }

  function reportInvestmentFormError(message) {
    const text = String(message || 'Failed to save investment instrument.')
    applyInvestmentFieldValidity(form, text)
    setInvestmentFormStatus(text, 'error')
  }

  function setElementVisible(element, visible) {
    if (element) {
      element.hidden = !visible
    }
  }

  function applyGenericFieldChrome(subtype) {
    const ui = investmentSubtypeUiConfig[subtype] || investmentSubtypeUiConfig['regular-bond']
    const fields = ui.fields || {}
    const roleFor = (name) => {
      if (
        [
          'maturityPreview',
          'purchasePreview',
          'gainPreview',
          'discountYieldPreview',
          'discountCurrentValuePreview',
          'inflationSchedulePreview'
        ].includes(name)
      ) {
        return 'output'
      }
      if (name === 'annualRate' && ui.annualRateReadOnly) {
        return 'derived'
      }
      return 'input'
    }
    Object.entries(fields).forEach(([name, fieldMeta]) => {
      if (!fieldMeta?.inputId) return
      const input = form.querySelector(`#${fieldMeta.inputId}`)
      const label = input ? input.closest('label') : null
      if (!label) return
      const required = Boolean(ui.required?.[name] ?? fieldMeta.required)
      applyFieldChrome(
        label,
        {
          label: fieldMeta.label,
          description: fieldMeta.description || '',
          required,
          role: roleFor(name),
          helpId: `${fieldMeta.inputId}-help`,
          labelClassName: 'field-label'
        },
        input
      )
    })
  }

  function setInvestmentFamilyTitle() {
    if (!box) return
    const summaryTitle = box.querySelector('.summary-title')
    if (summaryTitle) {
      summaryTitle.textContent = INVESTMENT_FAMILY_TITLE
    }
  }

  function rebuildInvestmentSubtypeOptions() {
    if (!subtypeInput) return

    const previousValue = subtypeInput.value || 'regular-bond'
    const options = [...GENERIC_BOND_SUBTYPE_OPTIONS]

    subtypeInput.innerHTML = ''
    options.forEach((entry) => {
      const option = document.createElement('option')
      option.value = entry.value
      option.textContent = entry.label
      subtypeInput.appendChild(option)
    })

    const availableValues = new Set(options.map((entry) => entry.value))
    subtypeInput.value = availableValues.has(previousValue) ? previousValue : 'regular-bond'
  }

  function closeInvestmentInfoPopup() {
    if (!infoPopup) {
      return
    }

    infoPopup.hidden = true
    activeInfoTrigger = null
  }

  function getHelpTextById(helpId) {
    if (!helpId) {
      return ''
    }

    const helpNode = document.getElementById(helpId)
    const helpParagraph = helpNode ? helpNode.querySelector('p') : null
    return helpParagraph ? helpParagraph.textContent.trim() : ''
  }

  function buildHelpText(helpId) {
    return getHelpTextById(helpId)
  }

  function getHelpTitle(button) {
    const aria = String(button.getAttribute('aria-label') || '').trim()
    if (aria) {
      return aria.replace(/\s+help$/i, '')
    }

    return 'Field info'
  }

  function positionInvestmentInfoPopup(triggerButton) {
    if (!infoPopup || !triggerButton) {
      return
    }

    const rect = triggerButton.getBoundingClientRect()
    const popupRect = infoPopup.getBoundingClientRect()
    const viewportWidth = window.innerWidth
    const viewportHeight = window.innerHeight
    const margin = 10

    let left = rect.left + rect.width / 2 - popupRect.width / 2
    left = Math.max(margin, Math.min(left, viewportWidth - popupRect.width - margin))

    let top = rect.bottom + 8
    if (top + popupRect.height > viewportHeight - margin) {
      top = rect.top - popupRect.height - 8
    }
    top = Math.max(margin, top)

    infoPopup.style.left = `${left}px`
    infoPopup.style.top = `${top}px`
  }

  function toggleInvestmentInfoPopup(button) {
    if (!infoPopup || !infoPopupTitle || !infoPopupText || !button) {
      return
    }

    if (activeInfoTrigger === button && !infoPopup.hidden) {
      closeInvestmentInfoPopup()
      return
    }

    const helpId = button.getAttribute('data-help-button')
    const helpText = buildHelpText(helpId)
    infoPopupTitle.textContent = getHelpTitle(button)
    infoPopupText.textContent = helpText || 'No additional details available.'
    infoPopup.hidden = false
    activeInfoTrigger = button
    positionInvestmentInfoPopup(button)
  }

  function applyInvestmentSubtypeUi(subtype) {
    setInvestmentFamilyTitle()
    clearInvestmentFormErrors()

    const ui = investmentSubtypeUiConfig[subtype] || investmentSubtypeUiConfig['regular-bond']

    setElementVisible(genericCoreRow, true)
    setElementVisible(genericSecondaryRow, true)
    setElementVisible(previewRow, true)

    const genericInputs = [
      issueDateInput,
      transactionDateInput,
      dueDateInput,
      principalInput,
      purchasePriceInput,
      annualRateInput,
      spreadRateInput,
      yearlyInflationInput,
      couponPeriodInput,
      saleDateInput,
      saleValueInput
    ]
    genericInputs.forEach((input) => {
      if (input) input.disabled = false
    })

    const showInflationControls =
      subtype === 'inflation-linked-bond' || subtype === 'custom-bond'

    setElementVisible(issueDateWrap, ui.visible.issueDate)
    setElementVisible(transactionDateWrap, ui.visible.transactionDate)
    setElementVisible(dueDateWrap, ui.visible.dueDate)
    setElementVisible(principalWrap, ui.visible.principal !== false)
    setElementVisible(purchasePriceWrap, ui.visible.purchasePrice !== false)
    setElementVisible(annualRateWrap, ui.visible.annualRate !== false)
    setElementVisible(spreadRateWrap, showInflationControls && ui.visible.spreadRate)
    setElementVisible(yearlyInflationWrap, showInflationControls && ui.visible.yearlyInflation)
    setElementVisible(couponPeriodWrap, ui.visible.couponPeriod)
    setElementVisible(saleDateWrap, ui.visible.saleDate)
    setElementVisible(saleValueWrap, ui.visible.saleValue)
    setElementVisible(discountYieldWrap, ui.visible.discountYieldPreview)
    setElementVisible(discountCurrentValueWrap, ui.visible.discountCurrentValuePreview)
    setElementVisible(inflationScheduleWrap, ui.visible.inflationSchedulePreview)

    if (annualRateInput) {
      annualRateInput.readOnly = Boolean(ui.annualRateReadOnly)
      if (ui.annualRateReadOnly) {
        annualRateInput.value = ''
      }
    }

    applyGenericFieldChrome(subtype)
  }

  const investmentPreviewController = createInvestmentPreviewSync({
    form,
    subtypeInput,
    issueDateInput,
    transactionDateInput,
    dueDateInput,
    principalInput,
    purchasePriceInput,
    annualRateInput,
    spreadRateInput,
    yearlyInflationInput,
    saleDateInput,
    saleValueInput,
    couponPeriodInput,
    purchasePreviewInput,
    maturityPreviewInput,
    gainPreviewInput,
    discountYieldPreviewInput,
    discountCurrentValuePreviewInput,
    inflationSchedulePreviewInput,
    createInvestmentMaturityPreview,
    onPreviewError: (message) => {
      applyInvestmentFieldValidity(form, message)
      setInvestmentFormStatus(message, 'warning')
    },
    onPreviewSuccess: () => {
      clearFieldValidity(form)
      if (formStatus?.dataset.level === 'warning') {
        setInvestmentFormStatus('', 'info')
      }
    }
  })
  const { syncInvestmentPreview } = investmentPreviewController

  function resetForm() {
    editingId = null
    if (form) {
      form.reset()
    }
    clearInvestmentFormErrors()
    if (subtypeInput) {
      subtypeInput.value = 'regular-bond'
      applyInvestmentSubtypeUi('regular-bond')
    }
    closeInvestmentInfoPopup()
    if (submitButton) {
      submitButton.textContent = 'Add Investment Instrument'
    }
    if (cancelButton) {
      cancelButton.hidden = true
    }
    syncInvestmentPreview()
  }

  function startSimplifiedEdit(id) {
    const instrumentBundles = getInstrumentBundles?.() || []
    const bundle = instrumentBundles.find(
      (entry) => entry.id === id && entry.instrumentType === 'investment'
    )
    if (!bundle || !form) {
      return false
    }

    const config = bundle.config || {}
    const subtypeFromConfig = config.subtype || 'regular-bond'
    editingId = id
    form.querySelector('#investment-label').value = bundle.label || 'Investment'
    form.querySelector('#investment-subtype').value = subtypeFromConfig
    form.querySelector('#investment-category').value = config.category || 'investment'
    form.querySelector('#investment-description').value = config.description || ''

    form.querySelector('#investment-issue-date').value = config.issueDate || ''
    form.querySelector('#investment-transaction-date').value =
      config.transactionDate || config.purchaseDate || ''
    form.querySelector('#investment-due-date').value =
      config.dueDate || config.maturityDate || ''
    form.querySelector('#investment-principal').value =
      config.principal !== undefined ? formatMoneyAmount(config.principal) : ''
    form.querySelector('#investment-purchase-price').value =
      config.purchasePrice !== undefined ? formatMoneyAmount(config.purchasePrice) : ''
    form.querySelector('#investment-annual-rate').value =
      config.annualRate !== undefined ? String(config.annualRate) : ''
    form.querySelector('#investment-spread-rate').value =
      config.spreadRate !== undefined ? String(config.spreadRate) : ''
    form.querySelector('#investment-yearly-inflation').value =
      config.yearlyInflationRaw ||
      (Array.isArray(config.yearlyInflation)
        ? config.yearlyInflation.map((entry) => `${entry.year}:${entry.rate}`).join(', ')
        : '')
    form.querySelector('#investment-coupon-period').value = config.couponPeriod || ''
    form.querySelector('#investment-sale-date').value = config.saleDate || ''
    form.querySelector('#investment-sale-value').value =
      config.saleValue !== undefined ? formatMoneyAmount(config.saleValue) : ''

    if (submitButton) {
      submitButton.textContent = 'Save Investment Instrument'
    }
    if (cancelButton) {
      cancelButton.hidden = false
    }
    applyInvestmentSubtypeUi(subtypeFromConfig)
    syncInvestmentPreview()
    openComposerBox?.('investment')
    return true
  }

  function startEdit(id) {
    if (tryStartCommercialEdit?.(id)) {
      return true
    }
    return startSimplifiedEdit(id)
  }

  function persistInvestmentBundle(bundle) {
    if (!bundle || !bundle.generatedFlows || !bundle.generatedFlows.length) {
      throw new Error(
        'Investment inputs did not produce any cash flows. Check required dates and amounts.'
      )
    }

    upsertInstrumentBundle?.(bundle)

    const firstDate = bundle.generatedFlows[0].date
    const lastDate = bundle.generatedFlows[bundle.generatedFlows.length - 1].date
    extendDateRange?.(firstDate, lastDate)

    clearInvestmentFormErrors()
    resetForm()
    notifySaved?.('Investment instrument saved.')
    collapseComposerBoxes?.()
    rerender?.()
  }

  function handleSubmit(event) {
    event.preventDefault()
    clearInvestmentFormErrors()

    try {
      const formData = new FormData(form)
      const subtype = String(formData.get('subtype') || 'regular-bond')
      const instrumentBundles = getInstrumentBundles?.() || []
      const meta = {
        id: editingId || undefined,
        label: String(formData.get('label') || '').trim(),
        category: String(formData.get('category') || '').trim() || 'investment',
        description: String(formData.get('description') || '').trim() || undefined,
        createdAt: editingId
          ? instrumentBundles.find((entry) => entry.id === editingId)?.createdAt
          : undefined
      }

      const rawTransactionDate = String(formData.get('transactionDate') || '').trim()
      const rawDueDate = String(formData.get('dueDate') || '').trim()

      const bundle = generateInvestmentInstrumentBundle({
        id: meta.id,
        label: meta.label || 'Investment',
        subtype,
        purchaseDate: rawTransactionDate,
        maturityDate: rawDueDate,
        issueDate: String(formData.get('issueDate') || '').trim(),
        transactionDate: rawTransactionDate,
        dueDate: rawDueDate,
        principal: parseMoneyAmount(formData.get('principal')),
        purchasePrice: parseMoneyAmount(formData.get('purchasePrice')),
        annualRate: Number(formData.get('annualRate')),
        spreadRate: Number(formData.get('spreadRate')),
        yearlyInflationRaw: String(formData.get('yearlyInflationRaw') || '').trim(),
        saleDate: String(formData.get('saleDate') || '').trim(),
        saleValue: parseMoneyAmount(formData.get('saleValue')),
        couponPeriod: String(formData.get('couponPeriod') || '').trim(),
        category: meta.category,
        description: meta.description,
        createdAt: meta.createdAt
      })

      persistInvestmentBundle(bundle)
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to save investment instrument.'
      reportInvestmentFormError(message)
    }
  }

  function bindHelpButtonsOnForms(forms) {
    forms.filter(Boolean).forEach((helpForm) => {
      helpForm.querySelectorAll('[data-help-button]').forEach((button) => {
        button.addEventListener('click', () => {
          toggleInvestmentInfoPopup(button)
        })
      })
      helpForm.querySelectorAll('[data-help-close]').forEach((button) => {
        button.addEventListener('click', () => {
          const helpId = button.getAttribute('data-help-close')
          const helpNode = helpId ? document.getElementById(helpId) : null
          if (helpNode) {
            helpNode.hidden = true
          }
          closeInvestmentInfoPopup()
        })
      })
    })
  }

  function bindInfoPopupChrome() {
    infoPopupClose?.addEventListener('click', closeInvestmentInfoPopup)
    window.addEventListener('resize', () => {
      if (activeInfoTrigger && !infoPopup?.hidden) {
        positionInvestmentInfoPopup(activeInfoTrigger)
      }
    })
    window.addEventListener(
      'scroll',
      () => {
        if (activeInfoTrigger && !infoPopup?.hidden) {
          positionInvestmentInfoPopup(activeInfoTrigger)
        }
      },
      true
    )
    document.addEventListener('click', (event) => {
      if (!infoPopup || infoPopup.hidden) {
        return
      }

      const target = event.target
      if (!(target instanceof Node)) {
        return
      }

      const clickedInfoButton = target instanceof Element && target.closest('[data-help-button]')
      if (infoPopup.contains(target) || clickedInfoButton) {
        return
      }

      closeInvestmentInfoPopup()
    })
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        closeInvestmentInfoPopup()
      }
    })
  }

  function bindEvents() {
    if (subtypeInput) {
      subtypeInput.addEventListener('change', () => {
        applyInvestmentSubtypeUi(subtypeInput.value)
        syncInvestmentPreview()
      })
    }
    investmentPreviewController.bindEvents()
    if (form) {
      form.addEventListener('submit', handleSubmit)
    }
    if (cancelButton) {
      cancelButton.addEventListener('click', () => {
        resetForm()
        collapseComposerBoxes?.()
      })
    }
  }

  function initialize({ helpForms = [] } = {}) {
    setInvestmentFamilyTitle()
    rebuildInvestmentSubtypeOptions()
    bindEvents()
    bindInfoPopupChrome()
    bindHelpButtonsOnForms([form, ...helpForms])
    applyInvestmentSubtypeUi(subtypeInput ? subtypeInput.value : 'regular-bond')
    syncInvestmentPreview()
  }

  return {
    initialize,
    resetForm,
    startEdit,
    getEditingId: () => editingId,
    isEditing: (id) => editingId === id,
    closeInfoPopup: closeInvestmentInfoPopup,
    toggleInfoPopup: toggleInvestmentInfoPopup,
    bindHelpButtonsOnForms,
    getForm: () => form,
    getRequiredElements: () => ({
      form,
      submitButton,
      cancelButton
    }),
    syncPreview: syncInvestmentPreview
  }
}

export { createSimplifiedInvestmentComposerHost }
