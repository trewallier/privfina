/**
 * Commercial investment composer host — UI orchestration extracted from
 * app-controller (ADR 0040). Family dispatch goes through
 * commercial-investment-family-registry.js. Market picker / autofill lives in
 * commercial-investment-market-panel.js (ADR 0056 / ROADMAP §6t).
 */
import { createInvestmentPreviewSync } from './previews.js'
import {
  buildCommercialInvestmentProductOptions,
  findCommercialInvestmentProduct
} from './investment-product-metadata.js'
import {
  getCommercialInvestmentFamily,
  listCommercialInvestmentFamilies,
  resolveCommercialInvestmentProductCodeFromBundle
} from './commercial-investment-family-registry.js'
import {
  setFormStatus,
  clearFieldValidity,
  applyInvestmentFieldValidity
} from './field-chrome.js'
import {
  formatMoneyAmount as formatMoneyAmountDefault,
  isMultipleOfDenomination
} from './money-format.js'
import {
  ensureAllCouponScheduleEditors,
  normalizeCouponEngineSyncFields,
  setActiveCouponScheduleEditor
} from './commercial-investment-coupon-schedule-editor.js'
import { createCommercialInvestmentMarketPanel } from './commercial-investment-market-panel.js'
import { createCommercialInvestmentTimelineController } from './commercial-investment-timeline.js'
import {
  applyCommercialPrematureSaleToBundle,
  commercialFamilySupportsPrematureSale,
  resolveCommercialPrematureSalePreview
} from './commercial-investment-early-sale.js'
import { applyFieldChrome } from './field-chrome.js'
import {
  buildCommercialInvestmentDefaultLabel,
  resolveCommercialFamilyShortName,
  shouldAutofillCommercialInvestmentLabel
} from './commercial-investment-label.js'

const COMMERCIAL_INVESTMENT_FAMILY_TITLE = 'Commercial Investment'
const COMMERCIAL_INVESTMENT_PRODUCT_OPTIONS = buildCommercialInvestmentProductOptions()
const DEFAULT_COMMERCIAL_INVESTMENT_PRODUCT =
  COMMERCIAL_INVESTMENT_PRODUCT_OPTIONS[0]?.value ||
  listCommercialInvestmentFamilies()[0]?.productCode ||
  'dkj'

function createCommercialInvestmentComposerHost({
  formatMoneyAmount = formatMoneyAmountDefault,
  getInstrumentBundles,
  upsertInstrumentBundle,
  openComposerBox,
  collapseComposerBoxes,
  notifySaved,
  rerender,
  extendDateRange,
  reportError,
  createInvestmentMaturityPreview,
  generateInvestmentInstrumentBundle,
  closeInfoPopup
} = {}) {
  const commercialInvestmentForm = document.getElementById('commercial-investment-form')
  const commercialInvestmentBox = document.getElementById('commercial-investment-box')
  const commercialInvestmentProductInput = document.getElementById(
    'commercial-investment-product'
  )
  const commercialInvestmentMarketRow = document.getElementById(
    'commercial-investment-market-row'
  )
  const commercialInvestmentPrintedFormedFilterRow = document.getElementById(
    'commercial-investment-printed-formed-filter-row'
  )
  const commercialInvestmentHidePrintedFormedInput = document.getElementById(
    'commercial-investment-hide-printed-formed'
  )
  const commercialInvestmentSeriesInput = document.getElementById(
    'commercial-investment-series'
  )
  const commercialInvestmentMarketHint = document.getElementById(
    'commercial-investment-market-hint'
  )
  const commercialInvestmentMarketAttribution = document.getElementById(
    'commercial-investment-market-attribution'
  )
  const commercialInvestmentFormStatus = document.getElementById(
    'commercial-investment-form-status'
  )
  const commercialInvestmentSubmitButton = document.getElementById(
    'commercial-investment-submit'
  )
  const commercialInvestmentCancelButton = document.getElementById(
    'commercial-investment-cancel-edit'
  )
  const commercialInvestmentDiscountYieldWrap = document.getElementById(
    'commercial-investment-discount-yield-wrap'
  )
  const commercialInvestmentDiscountCurrentValueWrap = document.getElementById(
    'commercial-investment-discount-current-value-wrap'
  )
  const commercialInvestmentInflationScheduleWrap = document.getElementById(
    'commercial-investment-inflation-schedule-wrap'
  )
  const commercialInvestmentPurchasePreviewInput = document.getElementById(
    'commercial-investment-purchase-preview'
  )
  const commercialInvestmentMaturityPreviewInput = document.getElementById(
    'commercial-investment-maturity-preview'
  )
  const commercialInvestmentGainPreviewInput = document.getElementById(
    'commercial-investment-gain-preview'
  )
  const commercialInvestmentDiscountYieldPreviewInput = document.getElementById(
    'commercial-investment-discount-yield-preview'
  )
  const commercialInvestmentDiscountCurrentValuePreviewInput = document.getElementById(
    'commercial-investment-discount-current-value-preview'
  )
  const commercialInvestmentInflationSchedulePreviewInput = document.getElementById(
    'commercial-investment-inflation-schedule-preview'
  )
  const commercialInvestmentSaleSection = document.getElementById(
    'commercial-investment-sale-section'
  )
  const commercialInvestmentSaleDateInput = document.getElementById(
    'commercial-investment-sale-date'
  )
  const commercialInvestmentSaleSettlePreviewInput = document.getElementById(
    'commercial-investment-sale-settle-preview'
  )
  const commercialInvestmentSalePricePreviewInput = document.getElementById(
    'commercial-investment-sale-price-preview'
  )
  const commercialInvestmentSaleHint = document.getElementById('commercial-investment-sale-hint')
  let salePreviewToken = 0

  const commercialFamilyPreviewInputs = listCommercialInvestmentFamilies().flatMap((entry) =>
    (entry.inputIds || []).map((id) => document.getElementById(id))
  )

  let editingCommercialInvestmentId = null
  let syncCommercialInvestmentPreview = () => {}

  const marketPanel = createCommercialInvestmentMarketPanel({
    form: commercialInvestmentForm,
    box: commercialInvestmentBox,
    productInput: commercialInvestmentProductInput,
    seriesInput: commercialInvestmentSeriesInput,
    marketRow: commercialInvestmentMarketRow,
    printedFormedFilterRow: commercialInvestmentPrintedFormedFilterRow,
    hidePrintedFormedInput: commercialInvestmentHidePrintedFormedInput,
    marketHint: commercialInvestmentMarketHint,
    marketAttribution: commercialInvestmentMarketAttribution,
    defaultProductCode: DEFAULT_COMMERCIAL_INVESTMENT_PRODUCT,
    syncPreview: () => syncCommercialInvestmentPreview()
  })

  const offeringTimeline = createCommercialInvestmentTimelineController({
    loader: marketPanel.getLoader(),
    getSelectedFamily: () =>
      commercialInvestmentProductInput?.value || DEFAULT_COMMERCIAL_INVESTMENT_PRODUCT,
    getHidePrintedFormed: () => Boolean(commercialInvestmentHidePrintedFormedInput?.checked)
  })

  function setElementVisible(element, visible) {
    if (element) {
      element.hidden = !visible
    }
  }

  function setCommercialInvestmentFamilyTitle() {
    if (!commercialInvestmentBox) return
    const summaryTitle = commercialInvestmentBox.querySelector('.summary-title')
    if (summaryTitle) {
      summaryTitle.textContent = COMMERCIAL_INVESTMENT_FAMILY_TITLE
    }
  }

  function rebuildCommercialInvestmentProductOptions() {
    if (!commercialInvestmentProductInput) return
    const previousValue =
      commercialInvestmentProductInput.value || DEFAULT_COMMERCIAL_INVESTMENT_PRODUCT
    commercialInvestmentProductInput.innerHTML = ''
    COMMERCIAL_INVESTMENT_PRODUCT_OPTIONS.filter((entry) => entry.available).forEach((entry) => {
      const option = document.createElement('option')
      option.value = entry.value
      option.textContent = entry.label
      commercialInvestmentProductInput.appendChild(option)
    })
    const availableValues = new Set(
      COMMERCIAL_INVESTMENT_PRODUCT_OPTIONS.map((entry) => entry.value)
    )
    commercialInvestmentProductInput.value = availableValues.has(previousValue)
      ? previousValue
      : DEFAULT_COMMERCIAL_INVESTMENT_PRODUCT
  }

  function setCommercialInvestmentFormStatus(message, level = 'info') {
    setFormStatus(commercialInvestmentFormStatus, message, level)
  }

  function clearCommercialInvestmentFormErrors() {
    clearFieldValidity(commercialInvestmentForm)
    setCommercialInvestmentFormStatus('', 'info')
  }

  function reportCommercialInvestmentFormError(message) {
    const textMessage = String(message || 'Failed to save commercial investment.')
    applyInvestmentFieldValidity(commercialInvestmentForm, textMessage)
    setCommercialInvestmentFormStatus(textMessage, 'error')
  }

  /**
   * Blur snaps amounts to denominationUnit; submit still rejects non-multiples
   * (e.g. paste + Enter without blur).
   */
  function assertCommercialInvestmentDenomination(productCode, formData) {
    const entry = getCommercialInvestmentFamily(productCode)
    if (!entry?.denomination) {
      return
    }
    const { formField, unit } = entry.denomination
    const amount = formData.get(formField)
    if (!isMultipleOfDenomination(amount, unit, { minimum: unit })) {
      const label = formField === 'faceValue' ? 'Face value' : 'Principal'
      throw new Error(
        `${label} must be a multiple of ${formatMoneyAmount(unit, { fractionDigits: 0 })} HUF.`
      )
    }
  }

  function applyCommercialInvestmentProductUi(productCode, { restoreMarketSeriesId } = {}) {
    setCommercialInvestmentFamilyTitle()
    clearCommercialInvestmentFormErrors()

    const code =
      productCode ||
      commercialInvestmentProductInput?.value ||
      DEFAULT_COMMERCIAL_INVESTMENT_PRODUCT
    const entry = getCommercialInvestmentFamily(code)

    void marketPanel.refreshFamily(code, { restoreMarketSeriesId }).then(() => {
      const state = marketPanel.getState()
      if (state?.family) {
        offeringTimeline.setSeriesForFamily(state.family, state.series || [])
      }
      offeringTimeline.refresh()
    })

    const families = listCommercialInvestmentFamilies()
    families.forEach((family) => {
      const wrap = document.getElementById(family.hostWrapId)
      if (wrap) wrap.hidden = true
      family.setFieldVisibility(commercialInvestmentForm, false)
      ;(family.inputIds || []).forEach((id) => {
        const input = document.getElementById(id)
        if (!input) return
        input.disabled = true
        input.required = false
      })
    })

    if (!entry) {
      setElementVisible(commercialInvestmentDiscountYieldWrap, false)
      setElementVisible(commercialInvestmentDiscountCurrentValueWrap, false)
      setElementVisible(commercialInvestmentInflationScheduleWrap, false)
      configurePrematureSaleSection({ supportsSale: false })
      return
    }

    // Seed face/principal defaults only on create; edit populate overwrites afterward.
    const setAmountDefaultIfEmpty = !editingCommercialInvestmentId

    configurePrematureSaleSection({
      supportsSale: commercialFamilySupportsPrematureSale(code)
    })

    const activeWrap = document.getElementById(entry.hostWrapId)
    if (activeWrap) activeWrap.hidden = false
    entry.setFieldVisibility(commercialInvestmentForm, true)
    ;(entry.inputIds || []).forEach((id) => {
      const input = document.getElementById(id)
      if (input) input.disabled = false
    })
    entry.applySpecToForm({
      form: commercialInvestmentForm,
      box: commercialInvestmentBox,
      setAmountDefaultIfEmpty
    })
    if (entry.composerProfile === 'coupon-bearing') {
      marketPanel.ensureDefaultPurchaseDate(
        marketPanel.commercialPurchaseOrSettlementInput(code)
      )
      normalizeCouponEngineSyncFields(commercialInvestmentForm, code)
      setActiveCouponScheduleEditor(commercialInvestmentForm, code)
    } else {
      setActiveCouponScheduleEditor(commercialInvestmentForm, null)
    }
    setElementVisible(
      commercialInvestmentDiscountYieldWrap,
      Boolean(entry.discountYieldPreview)
    )
    setElementVisible(
      commercialInvestmentDiscountCurrentValueWrap,
      Boolean(entry.discountCurrentValuePreview)
    )
    setElementVisible(
      commercialInvestmentInflationScheduleWrap,
      Boolean(entry.inflationSchedulePreview)
    )
  }

  const commercialInvestmentPreviewController = createInvestmentPreviewSync({
    form: commercialInvestmentForm,
    subtypeInput: commercialInvestmentProductInput,
    purchasePreviewInput: commercialInvestmentPurchasePreviewInput,
    maturityPreviewInput: commercialInvestmentMaturityPreviewInput,
    gainPreviewInput: commercialInvestmentGainPreviewInput,
    discountYieldPreviewInput: commercialInvestmentDiscountYieldPreviewInput,
    discountCurrentValuePreviewInput: commercialInvestmentDiscountCurrentValuePreviewInput,
    inflationSchedulePreviewInput: commercialInvestmentInflationSchedulePreviewInput,
    createInvestmentMaturityPreview,
    onPreviewError: (message) => {
      applyInvestmentFieldValidity(commercialInvestmentForm, message)
      setCommercialInvestmentFormStatus(message, 'warning')
    },
    onPreviewSuccess: () => {
      clearFieldValidity(commercialInvestmentForm)
      if (commercialInvestmentFormStatus?.dataset.level === 'warning') {
        setCommercialInvestmentFormStatus('', 'info')
      }
    },
    extraInputs: commercialFamilyPreviewInputs
  })
  syncCommercialInvestmentPreview = commercialInvestmentPreviewController.syncInvestmentPreview

  function applyPrematureSaleFieldChrome() {
    const saleDateLabel = commercialInvestmentSaleDateInput?.closest('label')
    const settleLabel = commercialInvestmentSaleSettlePreviewInput?.closest('label')
    const priceLabel = commercialInvestmentSalePricePreviewInput?.closest('label')
    if (saleDateLabel && commercialInvestmentSaleDateInput) {
      applyFieldChrome(
        saleDateLabel,
        {
          label: 'Premature sell date',
          description:
            'Optional secondary-market exit before maturity. Settlement rolls to the next HU-VIBER business day when needed.',
          required: false,
          role: 'input',
          helpId: 'commercial-investment-sale-date-help'
        },
        commercialInvestmentSaleDateInput
      )
    }
    if (settleLabel && commercialInvestmentSaleSettlePreviewInput) {
      applyFieldChrome(
        settleLabel,
        {
          label: 'Settlement date',
          description:
            'Calculated HU-VIBER settlement date (following roll when the sell date is not a business day).',
          required: false,
          role: 'derived',
          helpId: 'commercial-investment-sale-settle-preview-help'
        },
        commercialInvestmentSaleSettlePreviewInput
      )
    }
    if (priceLabel && commercialInvestmentSalePricePreviewInput) {
      applyFieldChrome(
        priceLabel,
        {
          label: 'Sell price',
          description:
            'Calculated sale proceeds on the settlement date from published bid (or MÁP Plusz nettó 100% inside the post-kamatjuttatás window).',
          required: false,
          role: 'derived',
          helpId: 'commercial-investment-sale-price-preview-help'
        },
        commercialInvestmentSalePricePreviewInput
      )
    }
  }

  function syncSaleSectionChevron() {
    if (!commercialInvestmentSaleSection) return
    const chevron = commercialInvestmentSaleSection.querySelector('.sale-section-chevron')
    if (chevron) {
      chevron.textContent = commercialInvestmentSaleSection.open ? '▼' : '▶'
    }
  }

  function setSaleSectionOpen(open) {
    if (!commercialInvestmentSaleSection) return
    commercialInvestmentSaleSection.open = Boolean(open)
    syncSaleSectionChevron()
  }

  function configurePrematureSaleSection({ supportsSale, forceOpen = null } = {}) {
    setElementVisible(commercialInvestmentSaleSection, supportsSale)
    if (commercialInvestmentSaleDateInput) {
      commercialInvestmentSaleDateInput.disabled = !supportsSale
      if (!supportsSale) {
        commercialInvestmentSaleDateInput.value = ''
      }
    }
    if (supportsSale) {
      applyPrematureSaleFieldChrome()
      const hasSale = Boolean(String(commercialInvestmentSaleDateInput?.value || '').trim())
      setSaleSectionOpen(forceOpen == null ? hasSale : forceOpen)
    } else {
      setSaleSectionOpen(false)
    }
    void syncSalePreview()
  }

  async function syncSalePreview() {
    const token = ++salePreviewToken
    if (!commercialInvestmentSaleSettlePreviewInput || !commercialInvestmentSalePricePreviewInput) {
      return
    }
    const sale = String(commercialInvestmentSaleDateInput?.value || '').trim()
    if (!sale || commercialInvestmentSaleDateInput?.disabled || !commercialInvestmentForm) {
      commercialInvestmentSaleSettlePreviewInput.value = ''
      commercialInvestmentSalePricePreviewInput.value = ''
      if (commercialInvestmentSaleHint) {
        commercialInvestmentSaleHint.hidden = true
        commercialInvestmentSaleHint.textContent = ''
      }
      return
    }

    const productCode =
      commercialInvestmentProductInput?.value || DEFAULT_COMMERCIAL_INVESTMENT_PRODUCT
    const formData = new FormData(commercialInvestmentForm)
    const marketState = marketPanel.getState()
    let quotesFile = null
    const seriesId = String(commercialInvestmentSeriesInput?.value || '').trim()
    const family = getCommercialInvestmentFamily(productCode)
    if (seriesId && family) {
      try {
        quotesFile = await marketPanel.getLoader().loadQuotes(family.marketFamily || productCode, seriesId)
      } catch {
        quotesFile = null
      }
    }
    if (token !== salePreviewToken) return

    const preview = resolveCommercialPrematureSalePreview({
      formData,
      productCode,
      saleDate: sale,
      quotesFile,
      settlementCalendarFile: marketState?.settlementCalendar || null
    })
    if (token !== salePreviewToken) return

    commercialInvestmentSaleSettlePreviewInput.value = preview.saleSettleDate || ''
    commercialInvestmentSalePricePreviewInput.value =
      preview.saleProceedsHuf != null
        ? formatMoneyAmount(preview.saleProceedsHuf, { fractionDigits: 0 })
        : ''
    if (commercialInvestmentSaleHint) {
      const hint = preview.hint || ''
      commercialInvestmentSaleHint.textContent = hint
      commercialInvestmentSaleHint.hidden = !hint
    }
  }

  function persistCommercialBundle(bundle) {
    if (!bundle || !bundle.generatedFlows || !bundle.generatedFlows.length) {
      throw new Error(
        'Investment inputs did not produce any cash flows. Check required dates and amounts.'
      )
    }
    marketPanel.stampMarketIdentity(bundle)
    upsertInstrumentBundle?.(bundle)
    const firstDate = bundle.generatedFlows[0].date
    const lastDate = bundle.generatedFlows[bundle.generatedFlows.length - 1].date
    extendDateRange?.(firstDate, lastDate)
    clearCommercialInvestmentFormErrors()
    resetForm()
    notifySaved?.('Commercial investment saved.')
    collapseComposerBoxes?.()
    rerender?.()
  }

  function resetForm() {
    editingCommercialInvestmentId = null
    if (commercialInvestmentForm) {
      commercialInvestmentForm.reset()
      const labelInput = commercialInvestmentForm.querySelector('#commercial-investment-label')
      if (labelInput) {
        delete labelInput.dataset.commercialDefaultLabel
      }
    }
    clearCommercialInvestmentFormErrors()
    if (commercialInvestmentProductInput && commercialInvestmentProductInput.options.length > 0) {
      commercialInvestmentProductInput.value = commercialInvestmentProductInput.options[0].value
    }
    marketPanel.resetControls()
    applyCommercialInvestmentProductUi()
    closeInfoPopup?.()
    if (commercialInvestmentSubmitButton) {
      commercialInvestmentSubmitButton.textContent = 'Add Commercial Investment'
    }
    if (commercialInvestmentCancelButton) {
      commercialInvestmentCancelButton.hidden = true
    }
    syncCommercialInvestmentPreview()
  }

  function resolveCommercialInvestmentProductCode(bundle) {
    return resolveCommercialInvestmentProductCodeFromBundle(bundle)
  }

  function startEdit(id) {
    const bundle = (getInstrumentBundles?.() || []).find(
      (entry) => entry.id === id && entry.instrumentType === 'investment'
    )
    if (!bundle || !commercialInvestmentForm) {
      return false
    }

    const productCode = resolveCommercialInvestmentProductCode(bundle)
    if (!productCode) {
      return false
    }

    const config = bundle.config || {}
    const product = findCommercialInvestmentProduct(productCode)
    const family = getCommercialInvestmentFamily(productCode)
    editingCommercialInvestmentId = id
    commercialInvestmentProductInput.value = productCode
    const labelInput = commercialInvestmentForm.querySelector('#commercial-investment-label')
    const restoredLabel =
      bundle.label || product?.spec?.ui?.formTitle || product?.spec?.displayName || 'Investment'
    if (labelInput) {
      labelInput.value = restoredLabel
      const familyShort = resolveCommercialFamilyShortName(family?.productSpec || product?.spec)
      const seriesDefault = buildCommercialInvestmentDefaultLabel(
        familyShort,
        config.marketSeriesName || ''
      )
      // Seed so series changes still refresh default-labeled rows after edit.
      if (seriesDefault && String(restoredLabel).trim() === seriesDefault) {
        labelInput.dataset.commercialDefaultLabel = seriesDefault
      } else {
        delete labelInput.dataset.commercialDefaultLabel
      }
    }
    commercialInvestmentForm.querySelector('#commercial-investment-category').value =
      config.category || 'investment'
    commercialInvestmentForm.querySelector('#commercial-investment-description').value =
      config.description || ''

    // Restore picker from persisted market identity without autofill overwrite.
    marketPanel.clearSelection()
    applyCommercialInvestmentProductUi(productCode, {
      restoreMarketSeriesId: config.marketSeriesId || ''
    })

    family?.populateEdit?.(commercialInvestmentForm, config, { formatMoneyAmount })
    if (commercialInvestmentSaleDateInput && commercialFamilySupportsPrematureSale(productCode)) {
      commercialInvestmentSaleDateInput.value = config.saleDate || ''
      configurePrematureSaleSection({
        supportsSale: true,
        forceOpen: Boolean(config.saleDate)
      })
    }

    commercialInvestmentSubmitButton.textContent = 'Save Commercial Investment'
    commercialInvestmentCancelButton.hidden = false
    syncCommercialInvestmentPreview()
    openComposerBox?.('commercial-investment')
    return true
  }

  async function handleSubmit(event) {
    event.preventDefault()
    clearCommercialInvestmentFormErrors()

    try {
      ensureAllCouponScheduleEditors(commercialInvestmentForm)
      const formData = new FormData(commercialInvestmentForm)
      const productCode = String(formData.get('productCode') || '').trim()
      const product = findCommercialInvestmentProduct(productCode)
      if (!product) {
        throw new Error('Select a commercial treasury investment product.')
      }

      const family = getCommercialInvestmentFamily(productCode)
      if (!family) {
        throw new Error(`Unsupported commercial investment product: ${productCode}`)
      }

      const seriesId = String(
        formData.get('marketSeriesId') || commercialInvestmentSeriesInput?.value || ''
      ).trim()
      const seriesName =
        marketPanel.getState()?.series?.find((entry) => entry.id === seriesId)?.name || ''
      const familyShort = resolveCommercialFamilyShortName(family.productSpec || product?.spec)
      const defaultLabel = buildCommercialInvestmentDefaultLabel(familyShort, seriesName)
      const labelInput = commercialInvestmentForm.querySelector('#commercial-investment-label')
      const previousDefault = String(labelInput?.dataset.commercialDefaultLabel || '').trim()
      let label = String(formData.get('label') || labelInput?.value || '').trim()
      if (shouldAutofillCommercialInvestmentLabel(label, previousDefault) && defaultLabel) {
        label = defaultLabel
      }
      if (!label) {
        label =
          defaultLabel ||
          family.productSpec?.ui?.formTitle ||
          product?.spec?.ui?.formTitle ||
          'Investment'
      }

      const meta = {
        id: editingCommercialInvestmentId || undefined,
        label,
        category: String(formData.get('category') || '').trim() || 'investment',
        description: String(formData.get('description') || '').trim() || undefined,
        createdAt: editingCommercialInvestmentId
          ? (getInstrumentBundles?.() || []).find(
              (entry) => entry.id === editingCommercialInvestmentId
            )?.createdAt
          : undefined
      }

      assertCommercialInvestmentDenomination(productCode, formData)

      const bundle = family.buildBundle(formData, meta, {
        createInvestmentMaturityPreview,
        generateInvestmentInstrumentBundle
      })

      const marketState = marketPanel.getState()
      await applyCommercialPrematureSaleToBundle({
        bundle,
        formData,
        productCode,
        saleDate: String(formData.get('saleDate') || '').trim(),
        settlementCalendarFile: marketState?.settlementCalendar || null,
        loadQuotes: (fam, seriesId) => marketPanel.getLoader().loadQuotes(fam, seriesId)
      })

      persistCommercialBundle(bundle)
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to save commercial investment.'
      reportCommercialInvestmentFormError(message)
      reportError?.(message)
    }
  }

  function bindEvents() {
    if (commercialInvestmentProductInput) {
      commercialInvestmentProductInput.addEventListener('change', () => {
        if (commercialInvestmentSeriesInput) {
          commercialInvestmentSeriesInput.value = ''
        }
        applyCommercialInvestmentProductUi(commercialInvestmentProductInput.value)
        syncCommercialInvestmentPreview()
      })
    }
    if (commercialInvestmentHidePrintedFormedInput) {
      commercialInvestmentHidePrintedFormedInput.addEventListener('change', () => {
        marketPanel.handlePrintedFormedFilterChange()
        offeringTimeline.refresh()
      })
    }
    if (commercialInvestmentSeriesInput) {
      commercialInvestmentSeriesInput.addEventListener('change', () => {
        void marketPanel.applySelection()
      })
    }
    listCommercialInvestmentFamilies().forEach((family) => {
      marketPanel.bindPurchaseSettlementAutofill(
        marketPanel.commercialPurchaseOrSettlementInput(family.productCode)
      )
    })
    commercialInvestmentPreviewController.bindEvents()
    if (commercialInvestmentSaleDateInput) {
      const onSaleDateChange = () => {
        const hasSale = Boolean(String(commercialInvestmentSaleDateInput.value || '').trim())
        if (hasSale) {
          setSaleSectionOpen(true)
        }
        void syncSalePreview()
      }
      commercialInvestmentSaleDateInput.addEventListener('change', onSaleDateChange)
      commercialInvestmentSaleDateInput.addEventListener('input', onSaleDateChange)
    }
    if (commercialInvestmentSaleSection) {
      commercialInvestmentSaleSection.addEventListener('toggle', syncSaleSectionChevron)
    }
    // Refresh sell-price preview when market series / purchase dates change.
    if (commercialInvestmentSeriesInput) {
      commercialInvestmentSeriesInput.addEventListener('change', () => {
        void syncSalePreview()
      })
    }
    listCommercialInvestmentFamilies().forEach((family) => {
      const purchaseInput = marketPanel.commercialPurchaseOrSettlementInput(family.productCode)
      purchaseInput?.addEventListener('change', () => {
        void syncSalePreview()
      })
    })
    if (commercialInvestmentForm) {
      commercialInvestmentForm.addEventListener('submit', (event) => {
        void handleSubmit(event)
      })
    }
    if (commercialInvestmentCancelButton) {
      commercialInvestmentCancelButton.addEventListener('click', () => {
        resetForm()
        collapseComposerBoxes?.()
      })
    }
  }

  function initialize() {
    listCommercialInvestmentFamilies().forEach((family) => {
      family.applySpecToForm({
        form: commercialInvestmentForm,
        box: commercialInvestmentBox
      })
    })
    ensureAllCouponScheduleEditors(commercialInvestmentForm)
    setCommercialInvestmentFamilyTitle()
    rebuildCommercialInvestmentProductOptions()
    bindEvents()
    applyCommercialInvestmentProductUi()
    syncCommercialInvestmentPreview()
    void offeringTimeline.prefetchAllFamilies()
  }

  return {
    initialize,
    resetForm,
    startEdit,
    getEditingId: () => editingCommercialInvestmentId,
    isEditing: (id) => editingCommercialInvestmentId === id,
    getForm: () => commercialInvestmentForm,
    applyProductUi: applyCommercialInvestmentProductUi,
    syncPreview: () => syncCommercialInvestmentPreview()
  }
}

export { createCommercialInvestmentComposerHost }
