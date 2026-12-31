/**
 * List workspace — configured-flow list render, DnD, duplicate/folder/status
 * persistence, and chart range wiring extracted from app-controller
 * (ADR 0056 / ROADMAP §6t).
 */
import {
  createFolder,
  deleteFolder,
  emptyListStatus,
  findItemLocation,
  moveItem,
  moveRootEntry,
  moveFolderToParent,
  normalizeListStatus,
  reconcileListStatus,
  removeItemFromStatus,
  renameFolder,
  seedListStatusOrder,
  setFolderCollapsed
} from '../list-status.js'
import {
  duplicateConfiguredItem as duplicateConfiguredItemState,
  duplicateFolder as duplicateFolderState
} from '../list-duplicate.js'
import { createIncludeSession } from '../list-include.js'
import { buildConfiguredRows, renderConfiguredLists } from '../render.js'
import {
  removeFlowById,
  buildEffectiveFlows,
  calculateCumulativeSeries,
  suggestRange
} from '../flows.js'
import { resolveRangePreset } from './chart-viewport.js'
import { createVizChartHost } from './viz-chart-host.js'
import {
  enrichCumulativeSeriesWithPositionValue,
  mergePositionValueSeries
} from './position-value-chart.js'
import {
  createConstantCurrencyChrome,
  enrichCumulativeSeriesWithConstantCurrency
} from './constant-currency-chart.js'
import { createMarketDataLoader } from './market-data-loader.js'
import { THEME_CHANGE_EVENT } from '../theme.js'
import {
  ONE_TIME_STORAGE_KEY,
  RECURRING_STORAGE_KEY,
  INSTRUMENT_BUNDLES_STORAGE_KEY,
  LIST_STATUS_STORAGE_KEY,
  STORAGE_SCHEMA_VERSION_KEY,
  saveObject
} from '../storage.js'
import { buildExportDocument, parseImportDocument } from '../import-export.js'
import { normalizeGovsecPortfolioAfterLoad } from './normalize-govsec-portfolio-after-load.js'
import {
  bundlesForGovsecPosition,
  govsecPositionKey,
  reconcileGovsecPositionBundles
} from './commercial-investment-position.js'
import {
  pickPrimarySecurityLegId,
  reconcileGovsecOfferingFolders
} from './commercial-investment-offering-folders.js'

function createListWorkspace({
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
  getOneTimeFlows,
  setOneTimeFlows,
  getRecurringFlows,
  setRecurringFlows,
  getInstrumentBundles,
  setInstrumentBundles,
  getListStatus,
  setListStatus,
  startOneTimeEdit,
  startRecurringEdit,
  startSalaryEdit,
  startSubscriptionEdit,
  startLoanEdit,
  startInvestmentEdit,
  startHomeSavingsEdit,
  resetOneTimeForm,
  resetRecurringForm,
  resetSalaryForm,
  resetSubscriptionForm,
  resetLoanForm,
  resetCommercialLoanForm,
  resetInvestmentForm,
  resetCommercialInvestmentForm,
  resetHomeSavingsForm,
  isEditingOneTime,
  isEditingRecurring,
  isEditingSalary,
  isEditingSubscription,
  isEditingLoan,
  isEditingCommercialLoan,
  isEditingInvestment,
  isEditingCommercialInvestment,
  isEditingHomeSavings
} = {}) {
  function knownConfiguredIds() {
    return [
      ...getOneTimeFlows().map((flow) => flow.id),
      ...getRecurringFlows().map((flow) => flow.id),
      ...getInstrumentBundles().map((bundle) => bundle.id)
    ]
  }

  function persistListStatus(nextStatus) {
    const reconciled = reconcileListStatus(nextStatus, knownConfiguredIds())
    setListStatus(reconciled)
    saveObject(LIST_STATUS_STORAGE_KEY, reconciled)
  }

  function dateOrderedConfiguredIds() {
    const configuredRows = buildConfiguredRows(
      getOneTimeFlows(),
      getRecurringFlows(),
      getInstrumentBundles(),
      () => true,
      {
        sortByDate: true
      }
    )
    return configuredRows.map((row) => row.id)
  }

  function syncListStatus() {
    const seeded = seedListStatusOrder(getListStatus(), dateOrderedConfiguredIds())
    persistListStatus(seeded)
  }

  const includeSession = createIncludeSession({
    findFolderIdForItem: (itemId) => findItemLocation(getListStatus(), itemId)?.folderId || null,
    findParentFolderId: (folderId) => {
      const folder = getListStatus().folders.find((entry) => entry.id === folderId)
      return folder?.parentFolderId || null
    }
  })
  const {
    isFlowIncluded,
    setFlowIncluded,
    isFolderIncluded,
    setFolderIncluded,
    isItemEffectivelyIncluded: isEffectivelyIncluded,
    forgetFlow,
    clear: clearIncludeSession
  } = includeSession

  function applyDuplicateResult(result) {
    if (!result) {
      return
    }
    setOneTimeFlows(result.oneTimeFlows, { replace: true })
    setRecurringFlows(result.recurringFlows, { replace: true })
    setInstrumentBundles(result.instrumentBundles, { replace: true })
    if (result.changed.oneTime) {
      saveCashFlowList(ONE_TIME_STORAGE_KEY, result.oneTimeFlows)
    }
    if (result.changed.recurring) {
      saveCashFlowList(RECURRING_STORAGE_KEY, result.recurringFlows)
    }
    if (result.changed.instruments) {
      saveCashFlowList(INSTRUMENT_BUNDLES_STORAGE_KEY, result.instrumentBundles)
    }
    persistListStatus(result.listStatus)
    rerender()
  }

  function duplicateConfiguredItem(id) {
    applyDuplicateResult(
      duplicateConfiguredItemState({
        id,
        oneTimeFlows: getOneTimeFlows(),
        recurringFlows: getRecurringFlows(),
        instrumentBundles: getInstrumentBundles(),
        listStatus: getListStatus(),
        createId: createFlowId
      })
    )
  }

  function duplicateFolder(folderId) {
    applyDuplicateResult(
      duplicateFolderState({
        folderId,
        oneTimeFlows: getOneTimeFlows(),
        recurringFlows: getRecurringFlows(),
        instrumentBundles: getInstrumentBundles(),
        listStatus: getListStatus(),
        createId: createFlowId
      })
    )
  }

  function resetRangeIfEmpty() {
    if (getOneTimeFlows().length || getRecurringFlows().length || getInstrumentBundles().length) {
      return
    }

    const fallbackDate = new Date().toISOString().slice(0, 10)
    startInput.value = fallbackDate
    endInput.value = fallbackDate
  }

  const clearRangePresetPressed = () => {
    if (!rangePresetGroup) {
      return
    }
    rangePresetGroup.querySelectorAll('[data-range-preset]').forEach((node) => {
      node.setAttribute('aria-pressed', 'false')
    })
  }

  const vizChart = createVizChartHost({
    chart,
    toolbar: chartToolbar,
    statusNode: chartViewStatus,
    legend: chartSeriesLegend
  })
  const vizMarketDataLoader = createMarketDataLoader()
  let vizSeriesRefreshToken = 0
  const constantCurrencyChrome = createConstantCurrencyChrome({
    getDefaultReferenceDate: () => startInput?.value || '',
    onChange: () => {
      rerender()
    }
  })

  function handleListDrop(payload, target) {
    if (!payload || !target) {
      return
    }

    if (payload.kind === 'folder') {
      const dragged = getListStatus().folders.find((entry) => entry.id === payload.id)
      if (dragged?.systemKey) {
        if (target.type === 'folder') {
          const targetFolder = getListStatus().folders.find(
            (entry) => entry.id === target.folderId
          )
          if (targetFolder && !targetFolder.systemKey) {
            // Nested security cards advertise the parent user folder + sibling index.
            persistListStatus(
              moveFolderToParent(
                getListStatus(),
                payload.id,
                target.folderId,
                Number.isInteger(target.index) ? target.index : null
              )
            )
            rerender()
            return
          }
          // Dropping onto another security card surface that still exposes its own id.
          if (targetFolder?.systemKey) {
            const parentId = targetFolder.parentFolderId || null
            if (parentId) {
              const siblings = getListStatus().folderChildOrder?.[parentId] || []
              const at = siblings.indexOf(targetFolder.id)
              persistListStatus(
                moveFolderToParent(
                  getListStatus(),
                  payload.id,
                  parentId,
                  at >= 0 ? at : siblings.length
                )
              )
            } else {
              const folderRootIndex = getListStatus().rootOrder.findIndex(
                (entry) => entry.kind === 'folder' && entry.id === target.folderId
              )
              if (folderRootIndex < 0) return
              persistListStatus(moveFolderToParent(getListStatus(), payload.id, null, folderRootIndex))
            }
            rerender()
            return
          }
          return
        }

        persistListStatus(moveFolderToParent(getListStatus(), payload.id, null, target.index))
        rerender()
        return
      }

      if (target.type === 'folder') {
        const folderRootIndex = getListStatus().rootOrder.findIndex(
          (entry) => entry.kind === 'folder' && entry.id === target.folderId
        )
        if (folderRootIndex < 0) {
          return
        }
        persistListStatus(
          moveRootEntry(getListStatus(), { kind: 'folder', id: payload.id }, folderRootIndex)
        )
        rerender()
        return
      }

      persistListStatus(
        moveRootEntry(getListStatus(), { kind: 'folder', id: payload.id }, target.index)
      )
      rerender()
      return
    }

    if (payload.kind !== 'item') {
      return
    }

    if (target.type === 'folder') {
      const targetFolder = getListStatus().folders.find((entry) => entry.id === target.folderId)
      // Security positions keep system-managed membership.
      // Remap beside the card at root, or into the parent user folder when nested.
      if (targetFolder?.systemKey) {
        if (targetFolder.parentFolderId) {
          persistListStatus(
            moveItem(getListStatus(), payload.id, {
              type: 'folder',
              folderId: targetFolder.parentFolderId
            })
          )
          rerender()
          return
        }
        const folderRootIndex = getListStatus().rootOrder.findIndex(
          (entry) => entry.kind === 'folder' && entry.id === target.folderId
        )
        if (folderRootIndex < 0) {
          return
        }
        persistListStatus(
          moveItem(getListStatus(), payload.id, {
            type: 'root',
            index: folderRootIndex
          })
        )
        rerender()
        return
      }
      // Nested security cards share the parent folderId but their dropIndex is
      // folderChildOrder space — do not reuse it as folderItemOrder insert index.
      const itemTarget =
        target.dropSurface === 'folder-security'
          ? { type: 'folder', folderId: target.folderId }
          : {
              type: 'folder',
              folderId: target.folderId,
              index: target.index
            }
      persistListStatus(moveItem(getListStatus(), payload.id, itemTarget))
      rerender()
      return
    }

    persistListStatus(
      moveItem(getListStatus(), payload.id, {
        type: 'root',
        index: target.index
      })
    )
    rerender()
  }

  function rerender() {
    syncListStatus()

    renderConfiguredLists({
      oneTimeFlows: getOneTimeFlows(),
      recurringFlows: getRecurringFlows(),
      instrumentBundles: getInstrumentBundles(),
      listStatus: getListStatus(),
      tableBody: rows,
      cardsContainer: cards,
      isFlowIncluded,
      isFolderIncluded,
      onToggleInclude: (id, included) => {
        setFlowIncluded(id, included)
        rerender()
      },
      onToggleFolderInclude: (folderId, included) => {
        setFolderIncluded(folderId, included)
        rerender()
      },
      onDuplicateItem: (id) => {
        duplicateConfiguredItem(id)
      },
      onDuplicateFolder: (folderId) => {
        const folder = getListStatus().folders.find((entry) => entry.id === folderId)
        if (folder?.systemKey) {
          return
        }
        duplicateFolder(folderId)
      },
      onEditSecurityPosition: (folderId) => {
        const childIds = getListStatus().folderItemOrder[folderId] || []
        const bundles = getInstrumentBundles().filter((bundle) => childIds.includes(bundle.id))
        const primaryId = pickPrimarySecurityLegId(bundles)
        if (!primaryId) {
          return
        }
        const target = bundles.find((bundle) => bundle.id === primaryId)
        if (target?.instrumentType === 'investment') {
          startInvestmentEdit?.(primaryId)
        }
      },
      onDeleteSecurityPosition: (folderId, folderName) => {
        const childIds = [...(getListStatus().folderItemOrder[folderId] || [])]
        const label = `security “${folderName || 'position'}” (${childIds.length} buy/sell transaction(s))`
        if (!confirmDelete?.(label)) {
          return
        }
        let nextBundles = getInstrumentBundles()
        let nextStatus = getListStatus()
        for (const id of childIds) {
          nextBundles = removeFlowById(nextBundles, id)
          nextStatus = removeItemFromStatus(nextStatus, id)
          forgetFlow(id)
          if (isEditingInvestment?.(id) || isEditingCommercialInvestment?.(id)) {
            resetInvestmentForm?.()
            resetCommercialInvestmentForm?.()
          }
        }
        nextStatus = deleteFolder(nextStatus, folderId)
        nextStatus = reconcileGovsecOfferingFolders(nextBundles, nextStatus)
        setInstrumentBundles(nextBundles, { replace: true })
        persistListStatus(nextStatus)
        saveCashFlowList(INSTRUMENT_BUNDLES_STORAGE_KEY, nextBundles)
        resetRangeIfEmpty()
        rerender()
      },
      onEditOneTime: (id) => {
        startOneTimeEdit?.(id)
      },
      onDeleteOneTime: (id) => {
        if (!confirmDelete?.('one-time cash flow')) {
          return
        }

        const next = removeFlowById(getOneTimeFlows(), id)
        setOneTimeFlows(next, { replace: true })
        forgetFlow(id)
        persistListStatus(removeItemFromStatus(getListStatus(), id))
        saveCashFlowList(ONE_TIME_STORAGE_KEY, next)

        if (isEditingOneTime?.(id)) {
          resetOneTimeForm?.()
        }

        resetRangeIfEmpty()
        rerender()
      },
      onEditRecurring: (id) => {
        startRecurringEdit?.(id)
      },
      onDeleteRecurring: (id) => {
        if (!confirmDelete?.('recurring cash flow')) {
          return
        }

        const next = removeFlowById(getRecurringFlows(), id)
        setRecurringFlows(next, { replace: true })
        forgetFlow(id)
        persistListStatus(removeItemFromStatus(getListStatus(), id))
        saveCashFlowList(RECURRING_STORAGE_KEY, next)

        if (isEditingRecurring?.(id)) {
          resetRecurringForm?.()
        }

        resetRangeIfEmpty()
        rerender()
      },
      onEditInstrument: (id) => {
        const target = getInstrumentBundles().find((bundle) => bundle.id === id)
        if (!target) {
          return
        }

        if (target.instrumentType === 'salary') {
          startSalaryEdit?.(id)
        } else if (target.instrumentType === 'subscription') {
          startSubscriptionEdit?.(id)
        } else if (target.instrumentType === 'loan') {
          startLoanEdit?.(id)
        } else if (target.instrumentType === 'investment') {
          startInvestmentEdit?.(id)
        } else if (target.instrumentType === 'home-savings') {
          startHomeSavingsEdit?.(id)
        }
      },
      onDeleteInstrument: (id) => {
        if (!confirmDelete?.('instrument')) {
          return
        }

        const removed = getInstrumentBundles().find((bundle) => bundle.id === id)
        const next = removeFlowById(getInstrumentBundles(), id)
        let nextStatus = removeItemFromStatus(getListStatus(), id)
        if (removed?.instrumentType === 'investment') {
          const key = govsecPositionKey(removed.config)
          if (key) {
            const siblings = bundlesForGovsecPosition(next, key)
            if (siblings.length > 0) {
              reconcileGovsecPositionBundles(siblings, null)
            }
          }
          nextStatus = reconcileGovsecOfferingFolders(next, nextStatus)
        }
        setInstrumentBundles(next, { replace: true })
        forgetFlow(id)
        persistListStatus(nextStatus)
        saveCashFlowList(INSTRUMENT_BUNDLES_STORAGE_KEY, next)

        if (isEditingSalary?.(id)) {
          resetSalaryForm?.()
        }

        if (isEditingSubscription?.(id)) {
          resetSubscriptionForm?.()
        }

        if (isEditingLoan?.(id)) {
          resetLoanForm?.()
        }

        if (isEditingCommercialLoan?.(id)) {
          resetCommercialLoanForm?.()
        }

        if (isEditingInvestment?.(id)) {
          resetInvestmentForm?.()
        }

        if (isEditingCommercialInvestment?.(id)) {
          resetCommercialInvestmentForm?.()
        }

        if (isEditingHomeSavings?.(id)) {
          resetHomeSavingsForm?.()
        }

        resetRangeIfEmpty()
        rerender()
      },
      onToggleFolder: (folderId, collapsed) => {
        persistListStatus(setFolderCollapsed(getListStatus(), folderId, collapsed))
        rerender()
      },
      onRenameFolder: (folderId, name) => {
        persistListStatus(renameFolder(getListStatus(), folderId, name))
        rerender()
      },
      onDeleteFolder: (folderId) => {
        persistListStatus(deleteFolder(getListStatus(), folderId))
        rerender()
      },
      onListDrop: handleListDrop
    })

    const startDate = startInput.value
    const endDate = endInput.value
    if (typeof document !== 'undefined') {
      document.dispatchEvent(new CustomEvent('privfina:chart-range-change'))
    }
    if (!startDate || !endDate || startDate > endDate) {
      // Invalid picker range: clear series; setSeries resets when picker dates change.
      vizSeriesRefreshToken += 1
      vizChart.clearInvalidRange({ startDate, endDate })
      return
    }

    const refreshToken = ++vizSeriesRefreshToken
    try {
      const oneTimeFlows = getOneTimeFlows()
      const recurringFlows = getRecurringFlows()
      const instrumentBundles = getInstrumentBundles()
      const includedOneTime = oneTimeFlows.filter((flow) => isEffectivelyIncluded(flow.id))
      const includedRecurring = recurringFlows.filter((flow) => isEffectivelyIncluded(flow.id))
      const includedBundles = instrumentBundles.filter((bundle) =>
        isEffectivelyIncluded(bundle.id)
      )
      const effectiveFlows = buildEffectiveFlows(
        includedOneTime,
        includedRecurring,
        startDate,
        endDate,
        includedBundles
      )
      const series = calculateCumulativeSeries(effectiveFlows)
      // Paint total + CF-only position immediately — never block chart on market I/O.
      const immediate = mergePositionValueSeries({
        cumulativeSeries: series,
        oneTimeFlows: includedOneTime,
        recurringFlows: includedRecurring,
        instrumentBundles: includedBundles,
        rangeEnd: endDate,
        quoteFilesByBundleId: new Map()
      })
      const referenceDate = constantCurrencyChrome.ensureReferenceDate(
        series[0]?.date || startDate
      )
      // Preserve zoom/pan across include/exclude and CRUD; setSeries resets only
      // when picker dates or series endpoints change.
      vizChart.setSeries(immediate, { startDate, endDate })

      const needsQuoteEnrichment = includedBundles.some((bundle) => {
        if (bundle?.instrumentType !== 'investment') {
          return false
        }
        const config = bundle.config || {}
        return Boolean(
          String(config.marketSeriesId || '').trim() && String(config.marketFamily || '').trim()
        )
      })

      void (async () => {
        let withPosition = immediate
        if (needsQuoteEnrichment) {
          try {
            withPosition = await enrichCumulativeSeriesWithPositionValue({
              cumulativeSeries: series,
              oneTimeFlows: includedOneTime,
              recurringFlows: includedRecurring,
              instrumentBundles: includedBundles,
              rangeEnd: endDate,
              marketDataLoader: vizMarketDataLoader
            })
          } catch {
            withPosition = immediate
          }
        }
        if (refreshToken !== vizSeriesRefreshToken) {
          return
        }

        try {
          const enriched = await enrichCumulativeSeriesWithConstantCurrency({
            cumulativeSeries: withPosition,
            referenceDate,
            buborTenor: constantCurrencyChrome.getBuborTenor(),
            marketDataLoader: vizMarketDataLoader
          })
          if (refreshToken !== vizSeriesRefreshToken) {
            return
          }
          constantCurrencyChrome.populateTenors(enriched.buborFile)
          vizChart.setSeries(enriched.series, {
            startDate,
            endDate,
            dashAfterByKey: enriched.dashAfterByKey || {}
          })
        } catch {
          if (refreshToken !== vizSeriesRefreshToken) {
            return
          }
          // Soft-fail overlays: keep total/position paint.
          if (withPosition !== immediate) {
            vizChart.setSeries(withPosition, { startDate, endDate, dashAfterByKey: {} })
          }
        }
      })()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      vizChart.showError(message)
    }
  }

  function applyDefaultRange() {
    const defaultRange = suggestRange([
      ...getOneTimeFlows().map((entry) => ({ date: entry.date })),
      ...getRecurringFlows().map((entry) => ({ date: entry.startDate })),
      ...getInstrumentBundles().flatMap((bundle) =>
        (bundle.generatedFlows || []).map((flow) => ({
          date: flow.date
        }))
      )
    ])
    startInput.value = defaultRange.startDate
    endInput.value = defaultRange.endDate
  }

  function bindEvents() {
    startInput.addEventListener('change', () => {
      clearRangePresetPressed()
      rerender()
    })
    endInput.addEventListener('change', () => {
      clearRangePresetPressed()
      rerender()
    })

    if (rangePresetGroup) {
      rangePresetGroup.addEventListener('click', (event) => {
        const button = event.target.closest('[data-range-preset]')
        if (!button) {
          return
        }
        const preset = button.getAttribute('data-range-preset')
        const flowDates = [
          ...getOneTimeFlows().map((entry) => entry.date),
          ...getRecurringFlows().map((entry) => entry.startDate),
          ...getInstrumentBundles().flatMap((bundle) =>
            (bundle.generatedFlows || []).map((flow) => flow.date)
          )
        ].filter(Boolean)
        const sortedDates = flowDates.slice().sort()
        const maxStart = sortedDates[0] || startInput.value
        const maxEnd = sortedDates[sortedDates.length - 1] || endInput.value
        const next = resolveRangePreset(preset, {
          endDate: endInput.value || maxEnd || new Date().toISOString().slice(0, 10),
          maxStart,
          maxEnd
        })
        startInput.value = next.startDate
        endInput.value = next.endDate
        rangePresetGroup.querySelectorAll('[data-range-preset]').forEach((node) => {
          node.setAttribute('aria-pressed', node === button ? 'true' : 'false')
        })
        rerender()
      })
    }

    if (newFolderButton) {
      newFolderButton.addEventListener('click', () => {
        const name = window.prompt('Folder name', 'Folder')
        if (name === null) {
          return
        }
        persistListStatus(createFolder(getListStatus(), name))
        rerender()
      })
    }

    if (exportButton) {
      exportButton.addEventListener('click', () => {
        syncListStatus()
        const exportDoc = buildExportDocument(
          getOneTimeFlows(),
          getRecurringFlows(),
          getInstrumentBundles(),
          getListStatus()
        )
        const blob = new Blob([JSON.stringify(exportDoc, null, 2)], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const stamp = exportDoc.exportedAt.slice(0, 10)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = `privfina-export-v${exportDoc.schemaVersion}-${stamp}.json`
        anchor.click()
        // Defer revoke so Chromium can start the download from the blob URL (Playwright smoke).
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
        setStorageStatus?.(
          `Exported JSON backup with schema v${exportDoc.schemaVersion}.`,
          'success'
        )
      })
    }

    if (importButton && importInput) {
      importButton.addEventListener('click', async () => {
        const file = importInput.files && importInput.files[0]
        if (!file) {
          setStorageStatus?.('Select a JSON file to import.', 'warning')
          return
        }

        try {
          const raw = await file.text()
          const parsed = JSON.parse(raw)
          const imported = parseImportDocument(parsed)
          const normalized = normalizeGovsecPortfolioAfterLoad(
            imported.instrumentBundles,
            normalizeListStatus(imported.listStatus || emptyListStatus()),
            () => createFlowId('instrument'),
            null
          )

          setOneTimeFlows(imported.oneTimeFlows, { replace: true })
          setRecurringFlows(imported.recurringFlows, { replace: true })
          setInstrumentBundles(normalized.bundles, { replace: true })
          clearIncludeSession()
          persistListStatus(normalized.listStatus)
          saveCashFlowList(ONE_TIME_STORAGE_KEY, imported.oneTimeFlows)
          saveCashFlowList(RECURRING_STORAGE_KEY, imported.recurringFlows)
          saveCashFlowList(INSTRUMENT_BUNDLES_STORAGE_KEY, normalized.bundles)
          localStorage.setItem(STORAGE_SCHEMA_VERSION_KEY, String(imported.schemaVersion))

          const importedRange = suggestRange([
            ...imported.oneTimeFlows.map((entry) => ({ date: entry.date })),
            ...imported.recurringFlows.map((entry) => ({ date: entry.startDate })),
            ...normalized.bundles.flatMap((bundle) =>
              (bundle.generatedFlows || []).map((flow) => ({
                date: flow.date
              }))
            )
          ])
          startInput.value = importedRange.startDate
          endInput.value = importedRange.endDate

          const extra = imported.warnings.length > 0 ? ` ${imported.warnings.join(' ')}` : ''
          setStorageStatus?.(
            `Imported ${imported.oneTimeFlows.length} one-time, ${imported.recurringFlows.length} recurring, and ${normalized.bundles.length} instrument bundles (schema v${imported.schemaVersion}).${extra}`,
            imported.warnings.length > 0 ? 'warning' : 'success'
          )
          rerender()
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Failed to import JSON data.'
          setStorageStatus?.(message, 'error')
        }
      })
    }

    document.addEventListener(THEME_CHANGE_EVENT, () => {
      // CSS tokens restyle the shell; refresh legend swatches + named-series line colors.
      vizChart.refreshTheme()
    })
  }

  function initialize() {
    syncListStatus()
    applyDefaultRange()
    bindEvents()
    rerender()
  }

  return {
    initialize,
    syncListStatus,
    persistListStatus,
    rerender,
    clearIncludeSession,
    getIncludeSession: () => includeSession
  }
}

export { createListWorkspace }
