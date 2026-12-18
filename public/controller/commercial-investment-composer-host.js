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
  applyFieldChrome,
  setFormStatus,
  clearFieldValidity,
  applyInvestmentFieldValidity
} from './field-chrome.js'
import {
  formatMoneyAmount as formatMoneyAmountDefault,
  isMultipleOfDenomination,
  parseMoneyAmount
} from './money-format.js'
import {
  ensureAllCouponScheduleEditors,
  normalizeCouponEngineSyncFields,
  setActiveCouponScheduleEditor
} from './commercial-investment-coupon-schedule-editor.js'
import { createCommercialInvestmentMarketPanel } from './commercial-investment-market-panel.js'
import { createCommercialInvestmentTimelineController } from './commercial-investment-timeline.js'
import {
  buildCommercialPrematureSaleLegBundle,
  clearInlineSaleFromBuyBundle,
  commercialFamilySupportsPrematureSale,
  resolveCommercialPrematureSalePreview
} from './commercial-investment-early-sale.js'
import {
  buildCommercialInvestmentDefaultLabel,
  resolveCommercialFamilyShortName,
  shouldAutofillCommercialInvestmentLabel
} from './commercial-investment-label.js'
import {
  availableFaceForPosition,
  bundlesForGovsecPosition,
  govsecPositionKey,
  isPrematureSaleLeg,
  reconcileGovsecPositionBundles,
  settleIsoForSaleDate,
  stampBuyLifecycleSource
} from './commercial-investment-position.js'
import {
  countBuyLegsForPosition,
  reconcileGovsecOfferingFolders
} from './commercial-investment-offering-folders.js'
import { bindCommercialInvestmentSecurityIdentity } from './commercial-investment-security-identity.js'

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
  deleteInstrumentBundle,
  getListStatus,
  setListStatus,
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
  const {
    productInput: commercialInvestmentProductInput,
    seriesInput: commercialInvestmentSeriesInput,
    labelInput: commercialInvestmentLabelInput,
    categoryInput: commercialInvestmentCategoryInput,
    descriptionInput: commercialInvestmentDescriptionInput,
    setLocked: setSecurityIdentityLocked
  } = bindCommercialInvestmentSecurityIdentity(document)
  const commercialInvestmentMarketRow = document.getElementById(
    'commercial-investment-market-row'
  )
  const commercialInvestmentPrintedFormedFilterRow = document.getElementById(
    'commercial-investment-printed-formed-filter-row'
  )
  const commercialInvestmentHidePrintedFormedInput = document.getElementById(
    'commercial-investment-hide-printed-formed'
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
  const commercialInvestmentBuySection = document.getElementById(
    'commercial-investment-buy-section'
  )
  const commercialInvestmentSaleSection = document.getElementById(
    'commercial-investment-sale-section'
  )
  const commercialInvestmentSaleDateInput = document.getElementById(
    'commercial-investment-sale-date'
  )
  const commercialInvestmentSaleFaceInput = document.getElementById(
    'commercial-investment-sale-face'
  )
  const commercialInvestmentSaleAllInput = document.getElementById(
    'commercial-investment-sale-all'
  )
  const commercialInvestmentSaleSettlePreviewInput = document.getElementById(
    'commercial-investment-sale-settle-preview'
  )
  const commercialInvestmentSalePricePreviewInput = document.getElementById(
    'commercial-investment-sale-price-preview'
  )
  const commercialInvestmentSaleHint = document.getElementById('commercial-investment-sale-hint')
  let salePreviewToken = 0
  let editingSellBundleId = null

  function createBundleId() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
    return `instrument-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
  }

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
    if (commercialInvestmentSaleFaceInput) {
      commercialInvestmentSaleFaceInput.disabled = !supportsSale
      if (!supportsSale) {
        commercialInvestmentSaleFaceInput.value = ''
      }
    }
    if (commercialInvestmentSaleAllInput) {
      commercialInvestmentSaleAllInput.disabled = !supportsSale
      if (!supportsSale) {
        commercialInvestmentSaleAllInput.checked = false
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

  function readSaleFaceFromForm() {
    if (!commercialInvestmentSaleFaceInput) return null
    const parsed = parseMoneyAmount(commercialInvestmentSaleFaceInput.value)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null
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
        quotesFile = await marketPanel
          .getLoader()
          .loadQuotes(family.marketFamily || productCode, seriesId)
      } catch {
        quotesFile = null
      }
    }
    if (token !== salePreviewToken) return

    const key =
      seriesId && family
        ? { marketFamily: family.marketFamily || productCode, marketSeriesId: seriesId }
        : null
    let availableFaceHuf = null
    if (key) {
      const settleIso = settleIsoForSaleDate(sale, marketState?.settlementCalendar || null)
      availableFaceHuf = availableFaceForPosition(
        getInstrumentBundles?.() || [],
        key,
        settleIso,
        marketState?.settlementCalendar || null,
        editingSellBundleId
      )
      // Include the in-progress buy principal when creating/editing this buy.
      const draftFace = Number(
        formData.get(family.denomination?.formField || 'principal') ||
          formData.get('faceValue') ||
          formData.get('principal')
      )
      if (Number.isFinite(draftFace) && draftFace > 0 && !editingCommercialInvestmentId) {
        availableFaceHuf += draftFace
      }
    }

    if (commercialInvestmentSaleAllInput?.checked && availableFaceHuf != null && availableFaceHuf > 0) {
      commercialInvestmentSaleFaceInput.value = formatMoneyAmount(availableFaceHuf, {
        fractionDigits: 0
      })
    }

    const preview = resolveCommercialPrematureSalePreview({
      formData,
      productCode,
      saleDate: sale,
      saleFaceHuf: readSaleFaceFromForm(),
      availableFaceHuf,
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

  function persistCommercialBundle(bundle, extraBundles = []) {
    if (!bundle || !bundle.generatedFlows || !bundle.generatedFlows.length) {
      throw new Error(
        'Investment inputs did not produce any cash flows. Check required dates and amounts.'
      )
    }
    marketPanel.stampMarketIdentity(bundle)
    for (const extra of extraBundles) {
      if (extra?.config && bundle.config) {
        extra.config.marketFamily = bundle.config.marketFamily
        extra.config.marketSeriesId = bundle.config.marketSeriesId
        extra.config.marketSeriesName = bundle.config.marketSeriesName
      }
    }

    const key = govsecPositionKey(bundle.config)
    const marketState = marketPanel.getState()
    const all = [...(getInstrumentBundles?.() || [])]
    const upserted = new Map(all.map((entry) => [entry.id, entry]))
    upserted.set(bundle.id, bundle)
    for (const extra of extraBundles) {
      if (extra?.id) upserted.set(extra.id, extra)
    }

    if (key) {
      const position = bundlesForGovsecPosition([...upserted.values()], key).map(
        (entry) => upserted.get(entry.id) || entry
      )
      // Fresh buy generation is the unsold lifecycle source; stamp before reconcile.
      if (!isPrematureSaleLeg(bundle.config)) {
        stampBuyLifecycleSource(bundle)
      }
      const buyIndex = position.findIndex((entry) => entry.id === bundle.id)
      if (buyIndex >= 0) position[buyIndex] = bundle
      for (const extra of extraBundles) {
        const idx = position.findIndex((entry) => entry.id === extra.id)
        if (idx >= 0) position[idx] = extra
        else position.push(extra)
      }
      reconcileGovsecPositionBundles(position, marketState?.settlementCalendar || null)
      for (const entry of position) {
        upsertInstrumentBundle?.(entry)
      }
    } else {
      upsertInstrumentBundle?.(bundle)
      for (const extra of extraBundles) {
        upsertInstrumentBundle?.(extra)
      }
    }

    const firstDate = bundle.generatedFlows[0].date
    const lastDate = bundle.generatedFlows[bundle.generatedFlows.length - 1].date
    extendDateRange?.(firstDate, lastDate)
    for (const extra of extraBundles) {
      const flows = extra.generatedFlows || []
      if (flows.length) {
        extendDateRange?.(flows[0].date, flows[flows.length - 1].date)
      }
    }
    if (typeof getListStatus === 'function' && typeof setListStatus === 'function') {
      setListStatus(
        reconcileGovsecOfferingFolders(getInstrumentBundles?.() || [], getListStatus())
      )
    }
    clearCommercialInvestmentFormErrors()
    resetForm()
    notifySaved?.('Commercial investment saved.')
    collapseComposerBoxes?.()
    rerender?.()
  }

  function resetForm() {
    editingCommercialInvestmentId = null
    editingSellBundleId = null
    setSecurityIdentityLocked(false)
    if (commercialInvestmentBuySection) {
      commercialInvestmentBuySection.open = true
    }
    if (commercialInvestmentForm) {
      commercialInvestmentForm.reset()
      if (commercialInvestmentLabelInput) {
        delete commercialInvestmentLabelInput.dataset.commercialDefaultLabel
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
    const restoredLabel =
      bundle.label || product?.spec?.ui?.formTitle || product?.spec?.displayName || 'Investment'
    if (commercialInvestmentLabelInput) {
      commercialInvestmentLabelInput.value = restoredLabel
      const familyShort = resolveCommercialFamilyShortName(family?.productSpec || product?.spec)
      const seriesDefault = buildCommercialInvestmentDefaultLabel(
        familyShort,
        config.marketSeriesName || ''
      )
      // Seed so series changes still refresh default-labeled rows after edit.
      if (seriesDefault && String(restoredLabel).trim() === seriesDefault) {
        commercialInvestmentLabelInput.dataset.commercialDefaultLabel = seriesDefault
      } else {
        delete commercialInvestmentLabelInput.dataset.commercialDefaultLabel
      }
    }
    if (commercialInvestmentCategoryInput) {
      commercialInvestmentCategoryInput.value = config.category || 'investment'
    }
    if (commercialInvestmentDescriptionInput) {
      commercialInvestmentDescriptionInput.value = config.description || ''
    }

    // Restore picker from persisted market identity without autofill overwrite.
    marketPanel.clearSelection()
    applyCommercialInvestmentProductUi(productCode, {
      restoreMarketSeriesId: config.marketSeriesId || ''
    })

    family?.populateEdit?.(commercialInvestmentForm, config, { formatMoneyAmount })

    // Edit opens the matching leg: sell rows edit that sale; buy rows leave sale empty to append.
    const key = govsecPositionKey(config)
    const siblings = key
      ? bundlesForGovsecPosition(getInstrumentBundles?.() || [], key)
      : []
    const editingSaleLeg = isPrematureSaleLeg(config)
    if (editingSaleLeg) {
      editingSellBundleId = id
      editingCommercialInvestmentId =
        siblings.find((entry) => !isPrematureSaleLeg(entry.config))?.id || id
    } else {
      editingSellBundleId = null
    }

    const buyCount = countBuyLegsForPosition(getInstrumentBundles?.() || [], key)
    setSecurityIdentityLocked(buyCount > 1)

    if (commercialInvestmentBuySection) {
      commercialInvestmentBuySection.open = !editingSaleLeg
      const buyChevron = commercialInvestmentBuySection.querySelector('.sale-section-chevron')
      if (buyChevron) {
        buyChevron.textContent = commercialInvestmentBuySection.open ? '▼' : '▶'
      }
    }

    if (commercialInvestmentSaleDateInput && commercialFamilySupportsPrematureSale(productCode)) {
      const saleConfig = editingSaleLeg ? config : {}
      commercialInvestmentSaleDateInput.value = saleConfig.saleDate || ''
      if (commercialInvestmentSaleFaceInput) {
        commercialInvestmentSaleFaceInput.value =
          saleConfig.saleFaceHuf != null
            ? formatMoneyAmount(saleConfig.saleFaceHuf, { fractionDigits: 0 })
            : ''
      }
      if (commercialInvestmentSaleAllInput) {
        commercialInvestmentSaleAllInput.checked = saleConfig.saleAllRemainingBound === true
      }
      configurePrematureSaleSection({
        supportsSale: true,
        forceOpen: editingSaleLeg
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
      // Disabled security-identity controls are omitted from FormData; fall back to .value.
      const productCode = String(
        formData.get('productCode') || commercialInvestmentProductInput?.value || ''
      ).trim()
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
      const previousDefault = String(
        commercialInvestmentLabelInput?.dataset.commercialDefaultLabel || ''
      ).trim()
      let label = String(
        formData.get('label') || commercialInvestmentLabelInput?.value || ''
      ).trim()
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
        category:
          String(
            formData.get('category') || commercialInvestmentCategoryInput?.value || ''
          ).trim() || 'investment',
        description:
          String(
            formData.get('description') || commercialInvestmentDescriptionInput?.value || ''
          ).trim() || undefined,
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
      clearInlineSaleFromBuyBundle(bundle)

      const marketState = marketPanel.getState()
      marketPanel.stampMarketIdentity(bundle)
      const saleDate = String(formData.get('saleDate') || '').trim()
      const saleAllRemainingBound = commercialInvestmentSaleAllInput?.checked === true
      let saleFaceHuf = readSaleFaceFromForm()
      const key = govsecPositionKey(bundle.config)
      let availableFaceHuf = null
      if (key && saleDate) {
        const settleIso = settleIsoForSaleDate(
          saleDate,
          marketState?.settlementCalendar || null
        )
        availableFaceHuf = availableFaceForPosition(
          getInstrumentBundles?.() || [],
          key,
          settleIso,
          marketState?.settlementCalendar || null,
          editingSellBundleId
        )
        const draftFace = Number(bundle.config?.principal ?? bundle.config?.faceValue)
        const alreadyCounted = (getInstrumentBundles?.() || []).some(
          (entry) => entry.id === bundle.id
        )
        if (Number.isFinite(draftFace) && draftFace > 0 && !alreadyCounted) {
          availableFaceHuf += draftFace
        }
        if (saleAllRemainingBound && availableFaceHuf != null) {
          saleFaceHuf = availableFaceHuf
        }
      }

      const extraBundles = []
      if (saleDate) {
        const existingSell =
          (getInstrumentBundles?.() || []).find((entry) => entry.id === editingSellBundleId) ||
          null
        const sellBundle = await buildCommercialPrematureSaleLegBundle({
          buyBundle: bundle,
          formData,
          productCode,
          saleDate,
          saleFaceHuf,
          saleAllRemainingBound,
          availableFaceHuf,
          existingSellBundle: existingSell,
          settlementCalendarFile: marketState?.settlementCalendar || null,
          loadQuotes: (fam, seriesId) => marketPanel.getLoader().loadQuotes(fam, seriesId),
          createId: createBundleId
        })
        if (sellBundle) {
          extraBundles.push(sellBundle)
        }
      } else if (editingSellBundleId) {
        deleteInstrumentBundle?.(editingSellBundleId)
        editingSellBundleId = null
      }

      persistCommercialBundle(bundle, extraBundles)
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
    if (commercialInvestmentSaleFaceInput) {
      const onSaleFaceChange = () => {
        if (commercialInvestmentSaleAllInput) {
          commercialInvestmentSaleAllInput.checked = false
        }
        void syncSalePreview()
      }
      commercialInvestmentSaleFaceInput.addEventListener('change', onSaleFaceChange)
      commercialInvestmentSaleFaceInput.addEventListener('input', onSaleFaceChange)
    }
    if (commercialInvestmentSaleAllInput) {
      commercialInvestmentSaleAllInput.addEventListener('change', () => {
        void syncSalePreview()
      })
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
