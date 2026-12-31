/**
 * SPA controller shell — DOM lookup, host construction, shared storage/cache,
 * and initController export. Composer UI lives in controller/*-composer-host.js
 * and list-workspace.js (ADR 0056 / ROADMAP §6t).
 */
import {
  ONE_TIME_STORAGE_KEY,
  RECURRING_STORAGE_KEY,
  INSTRUMENT_BUNDLES_STORAGE_KEY,
  LIST_STATUS_STORAGE_KEY,
  loadList,
  saveList,
  loadObject,
  saveObject
} from './storage.js'
import {
  normalizeOneTimeFlows,
  ensureFlowIds,
  checkStorageSchemaVersion
} from './import-export.js'
import { emptyListStatus, normalizeListStatus } from './list-status.js'
import {
  normalizeInstrumentBundles,
  generateSalaryInstrumentBundle,
  generateSubscriptionInstrumentBundle,
  createLoanRepaymentPreview,
  generateLoanInstrumentBundle,
  createInvestmentMaturityPreview,
  generateInvestmentInstrumentBundle,
  createHomeSavingsInstrumentBundle,
  resolveHomeSavingsSchedule
} from './instruments.js'
import { normalizeRecurringDefinitions } from './recurrence.js'
import { upsertFlowById, extendRange } from './flows.js'
import { sharedEvalResultCache } from './eval-cache.js'
import { createComposerManager } from './controller/composer.js'
import {
  createResponsiveShell,
  createToastController
} from './controller/responsive-shell.js'
import { createHomeSavingsComposerHost } from './controller/home-savings-composer-host.js'
import { createCommercialInvestmentComposerHost } from './controller/commercial-investment-composer-host.js'
import { createCommercialLoanComposerHost } from './controller/commercial-loan-composer-host.js'
import { createSimplifiedInvestmentComposerHost } from './controller/simplified-investment-composer-host.js'
import { createSimpleFlowComposers } from './controller/simple-flow-composers.js'
import { createListWorkspace } from './controller/list-workspace.js'
import { createInflationForecastChart } from './controller/inflation-forecast-chart.js'
import { bindInflationAlgorithmSelector } from './controller/inflation-selector.js'
import { formatMoneyAmount, bindMoneyAmountInputs } from './controller/money-format.js'
import { applyFixedRateLoanSpecToForm } from './controller/fixed-rate-loan-form.js'
import { normalizeGovsecPortfolioAfterLoad } from './controller/normalize-govsec-portfolio-after-load.js'

function saveCashFlowList(key, value) {
  saveList(key, value)
  // Definition/bundle mutations invalidate all cached expand/evaluate results.
  sharedEvalResultCache.invalidateAll()
}

function createFlowId(prefix) {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }

  return `${prefix}-${Date.now()}`
}

function initController() {
  const schemaWarning = document.getElementById('schema-warning')
  const storageStatus = document.getElementById('storage-status')
  const exportButton = document.getElementById('export-json-button')
  const importInput = document.getElementById('import-json-input')
  const importButton = document.getElementById('import-json-button')
  const newFolderButton = document.getElementById('new-folder-button')
  const rows = document.getElementById('configured-flow-rows')
  const cards = document.getElementById('configured-flow-cards')
  const chart = document.getElementById('chart')
  const chartToolbar = document.getElementById('chart-toolbar')
  const chartViewStatus = document.getElementById('chart-view-status')
  const chartSeriesLegend = document.getElementById('chart-series-legend')
  const rangePresetGroup = document.querySelector('.viz-range-presets')
  const startInput = document.getElementById('range-start')
  const endInput = document.getElementById('range-end')
  const shellRoot = document.querySelector('main')
  const mobileNav = document.getElementById('mobile-nav')
  const appToast = document.getElementById('app-toast')
  const composeBackButton = document.getElementById('compose-back')
  const composeTitle = document.getElementById('compose-title')
  const addTypePicker = document.getElementById('add-type-picker')
  const flowComposer = document.getElementById('flow-composer')
  const toggleComposerButton = document.getElementById('toggle-composer')
  const openOneTimeBoxButton = document.getElementById('open-one-time-box')
  const openRecurringBoxButton = document.getElementById('open-recurring-box')
  const openSalaryBoxButton = document.getElementById('open-salary-box')
  const openSubscriptionBoxButton = document.getElementById('open-subscription-box')
  const openLoanBoxButton = document.getElementById('open-loan-box')
  const openCommercialLoanBoxButton = document.getElementById('open-commercial-loan-box')
  const openInvestmentBoxButton = document.getElementById('open-investment-box')
  const openCommercialInvestmentBoxButton = document.getElementById(
    'open-commercial-investment-box'
  )
  const openHomeSavingsBoxButton = document.getElementById('open-home-savings-box')
  const oneTimeBox = document.getElementById('one-time-box')
  const recurringBox = document.getElementById('recurring-box')
  const salaryBox = document.getElementById('salary-box')
  const subscriptionBox = document.getElementById('subscription-box')
  const loanBox = document.getElementById('loan-box')
  const commercialLoanBox = document.getElementById('commercial-loan-box')
  const investmentBox = document.getElementById('investment-box')
  const commercialInvestmentBox = document.getElementById('commercial-investment-box')
  const homeSavingsBox = document.getElementById('home-savings-box')

  if (!rows || !chart || !startInput || !endInput) {
    return
  }

  const schemaCheck = checkStorageSchemaVersion()
  if (schemaWarning) {
    if (schemaCheck.warnings.length > 0) {
      schemaWarning.hidden = false
      schemaWarning.textContent = schemaCheck.warnings.join(' ')
      console.warn(schemaWarning.textContent)
    } else {
      schemaWarning.hidden = true
      schemaWarning.textContent = ''
    }
  }

  function setStorageStatus(message, level) {
    if (!storageStatus) {
      return
    }
    storageStatus.textContent = message
    storageStatus.dataset.level = level || 'info'
  }

  let oneTimeFlows = ensureFlowIds(normalizeOneTimeFlows(loadList(ONE_TIME_STORAGE_KEY)), 'one')
  const rawRecurringFlows = loadList(RECURRING_STORAGE_KEY)
  let recurringFlows = ensureFlowIds(normalizeRecurringDefinitions(rawRecurringFlows), 'recurring')
  const rawInstrumentBundles = loadList(INSTRUMENT_BUNDLES_STORAGE_KEY)
  let instrumentBundles = ensureFlowIds(
    normalizeInstrumentBundles(rawInstrumentBundles),
    'instrument'
  )
  let listStatus = normalizeListStatus(loadObject(LIST_STATUS_STORAGE_KEY) || emptyListStatus())
  {
    const normalized = normalizeGovsecPortfolioAfterLoad(
      instrumentBundles,
      listStatus,
      () => createFlowId('instrument'),
      null
    )
    instrumentBundles = normalized.bundles
    listStatus = normalized.listStatus
    if (normalized.changed) {
      saveCashFlowList(INSTRUMENT_BUNDLES_STORAGE_KEY, instrumentBundles)
    }
  }
  saveObject(LIST_STATUS_STORAGE_KEY, listStatus)

  const toast = createToastController(appToast)
  const COMPOSE_TITLES = {
    'one-time': 'One-time flow',
    recurring: 'Recurring flow',
    salary: 'Salary instrument',
    subscription: 'Subscription instrument',
    loan: 'Simplified loan',
    'commercial-loan': 'Commercial loan',
    investment: 'Simplified investment',
    'commercial-investment': 'Commercial investment',
    'home-savings': 'Home savings'
  }

  function updateComposeTitle(type, pickingType) {
    if (!composeTitle) {
      return
    }
    if (pickingType) {
      composeTitle.textContent = 'Choose what to add'
      return
    }
    composeTitle.textContent = COMPOSE_TITLES[type] || 'Add cash flow'
  }

  const shell = createResponsiveShell({
    root: shellRoot,
    mobileNav,
    onViewChange: (view, state) => {
      updateComposeTitle(state.composeType, state.pickingType)
      if (view === 'browse' || view === 'chart') {
        window.scrollTo({ top: 0, behavior: 'smooth' })
      }
    }
  })
  shell.bindMedia()
  shell.bindMobileNav()

  const composerManager = createComposerManager({
    flowComposer,
    toggleComposerButton,
    boxes: {
      'one-time': oneTimeBox,
      recurring: recurringBox,
      salary: salaryBox,
      subscription: subscriptionBox,
      loan: loanBox,
      'commercial-loan': commercialLoanBox,
      investment: investmentBox,
      'commercial-investment': commercialInvestmentBox,
      'home-savings': homeSavingsBox
    },
    openButtons: {
      'one-time': openOneTimeBoxButton,
      recurring: openRecurringBoxButton,
      salary: openSalaryBoxButton,
      subscription: openSubscriptionBoxButton,
      loan: openLoanBoxButton,
      'commercial-loan': openCommercialLoanBoxButton,
      investment: openInvestmentBoxButton,
      'commercial-investment': openCommercialInvestmentBoxButton,
      'home-savings': openHomeSavingsBoxButton
    },
    onOpenBox: (type) => {
      shell.enterCompose(type)
      updateComposeTitle(type, false)
    },
    onCollapse: () => {
      if (shell.isNarrow()) {
        shell.exitCompose()
      }
    }
  })
  const { collapseComposerBoxes, openComposerBox } = composerManager
  composerManager.bindEvents()

  function confirmDelete(label) {
    return window.confirm(`Delete this ${label}? This cannot be undone.`)
  }

  function notifySaved(message) {
    toast.show(message, 'success')
    setStorageStatus(message, 'success')
  }

  applyFixedRateLoanSpecToForm({
    loanForm: document.getElementById('loan-form'),
    loanBox
  })

  bindMoneyAmountInputs(document)

  /** Filled after list workspace is constructed. */
  let listWorkspace = null
  const rerender = () => listWorkspace?.rerender()

  function upsertInstrumentBundle(bundle) {
    instrumentBundles = upsertFlowById(instrumentBundles, bundle)
    saveCashFlowList(INSTRUMENT_BUNDLES_STORAGE_KEY, instrumentBundles)
  }

  function deleteInstrumentBundle(id) {
    const target = String(id || '').trim()
    if (!target) return
    instrumentBundles = instrumentBundles.filter((entry) => entry.id !== target)
    saveCashFlowList(INSTRUMENT_BUNDLES_STORAGE_KEY, instrumentBundles)
  }

  function extendDateRange(firstDate, lastDate) {
    const updatedRange = extendRange(startInput.value, endInput.value, firstDate, lastDate)
    startInput.value = updatedRange.startDate
    endInput.value = updatedRange.endDate
  }

  const commercialLoanHost = createCommercialLoanComposerHost({
    formatMoneyAmount,
    getInstrumentBundles: () => instrumentBundles,
    upsertInstrumentBundle,
    openComposerBox,
    collapseComposerBoxes,
    notifySaved,
    rerender,
    extendDateRange,
    reportError: (message) => setStorageStatus(message, 'error'),
    generateLoanInstrumentBundle,
    createLoanRepaymentPreview
  })

  /** Late-bound cross-host callbacks (avoid temporal dead zone). */
  let commercialInvestmentHost = null
  let simplifiedInvestmentHost = null

  simplifiedInvestmentHost = createSimplifiedInvestmentComposerHost({
    formatMoneyAmount,
    getInstrumentBundles: () => instrumentBundles,
    upsertInstrumentBundle,
    openComposerBox,
    collapseComposerBoxes,
    notifySaved,
    rerender,
    extendDateRange,
    createInvestmentMaturityPreview,
    generateInvestmentInstrumentBundle,
    tryStartCommercialEdit: (id) => commercialInvestmentHost?.startEdit(id)
  })

  const homeSavingsHost = createHomeSavingsComposerHost({
    resolveHomeSavingsSchedule,
    createHomeSavingsInstrumentBundle,
    formatMoneyAmount,
    getInstrumentBundles: () => instrumentBundles,
    upsertInstrumentBundle,
    openComposerBox,
    collapseComposerBoxes,
    notifySaved,
    rerender,
    extendDateRange,
    reportError: (message) => setStorageStatus(message, 'error')
  })

  commercialInvestmentHost = createCommercialInvestmentComposerHost({
    formatMoneyAmount,
    getInstrumentBundles: () => instrumentBundles,
    upsertInstrumentBundle,
    deleteInstrumentBundle,
    getListStatus: () => listStatus,
    setListStatus: (next) => {
      listStatus = next
      saveObject(LIST_STATUS_STORAGE_KEY, listStatus)
    },
    openComposerBox,
    collapseComposerBoxes,
    notifySaved,
    rerender,
    extendDateRange,
    reportError: (message) => setStorageStatus(message, 'error'),
    createInvestmentMaturityPreview,
    generateInvestmentInstrumentBundle,
    closeInfoPopup: () => simplifiedInvestmentHost?.closeInfoPopup()
  })

  const simpleFlows = createSimpleFlowComposers({
    formatMoneyAmount,
    createFlowId,
    getOneTimeFlows: () => oneTimeFlows,
    setOneTimeFlows: (next) => {
      oneTimeFlows = next
    },
    getRecurringFlows: () => recurringFlows,
    setRecurringFlows: (next) => {
      recurringFlows = next
    },
    getInstrumentBundles: () => instrumentBundles,
    upsertInstrumentBundle,
    openComposerBox,
    collapseComposerBoxes,
    notifySaved,
    rerender,
    extendDateRange,
    reportError: (message) => setStorageStatus(message, 'error'),
    saveOneTimeFlows: (flows) => saveCashFlowList(ONE_TIME_STORAGE_KEY, flows),
    saveRecurringFlows: (flows) => saveCashFlowList(RECURRING_STORAGE_KEY, flows),
    generateSalaryInstrumentBundle,
    generateSubscriptionInstrumentBundle,
    generateLoanInstrumentBundle,
    createLoanRepaymentPreview,
    tryStartCommercialLoanEdit: (id) => commercialLoanHost.startEdit(id)
  })

  const required = simpleFlows.getRequiredElements?.() || {}
  const investmentRequired = simplifiedInvestmentHost.getRequiredElements?.() || {}
  if (
    !required.oneTimeForm ||
    !required.recurringForm ||
    !required.salaryForm ||
    !required.subscriptionForm ||
    !required.loanForm ||
    !investmentRequired.form ||
    !required.oneTimeSubmitButton ||
    !required.recurringSubmitButton ||
    !required.salarySubmitButton ||
    !required.subscriptionSubmitButton ||
    !required.loanSubmitButton ||
    !investmentRequired.submitButton ||
    !required.oneTimeCancelButton ||
    !required.recurringCancelButton ||
    !required.salaryCancelButton ||
    !required.subscriptionCancelButton ||
    !required.loanCancelButton ||
    !investmentRequired.cancelButton ||
    !rows ||
    !chart ||
    !startInput ||
    !endInput
  ) {
    return
  }

  listWorkspace = createListWorkspace({
    rows,
    cards,
    chart,
    chartToolbar,
    chartViewStatus,
    chartSeriesLegend,
    rangePresetGroup,
    startInput,
    endInput,
    newFolderButton,
    exportButton,
    importButton,
    importInput,
    createFlowId,
    saveCashFlowList,
    setStorageStatus,
    confirmDelete,
    getOneTimeFlows: () => oneTimeFlows,
    setOneTimeFlows: (next) => {
      oneTimeFlows = next
    },
    getRecurringFlows: () => recurringFlows,
    setRecurringFlows: (next) => {
      recurringFlows = next
    },
    getInstrumentBundles: () => instrumentBundles,
    setInstrumentBundles: (next) => {
      instrumentBundles = next
    },
    getListStatus: () => listStatus,
    setListStatus: (next) => {
      listStatus = next
    },
    startOneTimeEdit: (id) => simpleFlows.startOneTimeEdit(id),
    startRecurringEdit: (id) => simpleFlows.startRecurringEdit(id),
    startSalaryEdit: (id) => simpleFlows.startSalaryEdit(id),
    startSubscriptionEdit: (id) => simpleFlows.startSubscriptionEdit(id),
    startLoanEdit: (id) => simpleFlows.startLoanEdit(id),
    startInvestmentEdit: (id) => simplifiedInvestmentHost.startEdit(id),
    startHomeSavingsEdit: (id) => homeSavingsHost.startEdit(id),
    resetOneTimeForm: () => simpleFlows.resetOneTimeForm(),
    resetRecurringForm: () => simpleFlows.resetRecurringForm(),
    resetSalaryForm: () => simpleFlows.resetSalaryForm(),
    resetSubscriptionForm: () => simpleFlows.resetSubscriptionForm(),
    resetLoanForm: () => simpleFlows.resetLoanForm(),
    resetCommercialLoanForm: () => commercialLoanHost.resetForm(),
    resetInvestmentForm: () => simplifiedInvestmentHost.resetForm(),
    resetCommercialInvestmentForm: () => commercialInvestmentHost.resetForm(),
    resetHomeSavingsForm: () => homeSavingsHost.resetForm(),
    isEditingOneTime: (id) => simpleFlows.isEditingOneTime(id),
    isEditingRecurring: (id) => simpleFlows.isEditingRecurring(id),
    isEditingSalary: (id) => simpleFlows.isEditingSalary(id),
    isEditingSubscription: (id) => simpleFlows.isEditingSubscription(id),
    isEditingLoan: (id) => simpleFlows.isEditingLoan(id),
    isEditingCommercialLoan: (id) => commercialLoanHost.isEditing(id),
    isEditingInvestment: (id) => simplifiedInvestmentHost.isEditing(id),
    isEditingCommercialInvestment: (id) => commercialInvestmentHost.isEditing(id),
    isEditingHomeSavings: (id) => homeSavingsHost.isEditing(id)
  })

  if (addTypePicker) {
    addTypePicker.addEventListener('click', (event) => {
      const button = event.target.closest('[data-add-type]')
      if (!button) {
        return
      }
      const type = button.getAttribute('data-add-type')
      if (!type) {
        return
      }
      openComposerBox(type)
    })
  }

  if (composeBackButton) {
    composeBackButton.addEventListener('click', () => {
      collapseComposerBoxes()
      if (shell.isNarrow()) {
        shell.exitCompose()
      }
    })
  }

  commercialLoanHost.initialize()
  commercialInvestmentHost.initialize()
  homeSavingsHost.initialize()
  simpleFlows.initialize()
  // Shared floating info popup: bind chips on loan + commercial forms too.
  simplifiedInvestmentHost.initialize({
    helpForms: [
      simpleFlows.getLoanForm?.(),
      commercialLoanHost.getForm?.(),
      commercialInvestmentHost.getForm?.()
    ].filter(Boolean)
  })
  listWorkspace.initialize()
  const inflationChart = createInflationForecastChart()
  const inflationSelector = bindInflationAlgorithmSelector({
    getYearAverages: () => inflationChart.getModel()?.yearAverages || []
  })
  void inflationChart.refresh().then(() => {
    inflationSelector.renderSuggestion()
  })
}

export { initController }
