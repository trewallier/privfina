import { formatMoneyAmount } from './controller/money-format.js'
import { buildListOutline } from './list-status.js'
import { bindDraggable, bindDropSurface, cancelActiveListDrag } from './list-dnd.js'
import { computeRecurringLifetimeTotal } from './recurrence.js'
import {
  appendSecurityPositionCard,
  appendSecurityPositionTableRows,
  isSecurityPositionFolder
} from './render-security-position.js'

const LIST_AMOUNT_FRACTION_DIGITS = 0

function signedFlowSum(flows) {
  return (Array.isArray(flows) ? flows : []).reduce((sum, flow) => {
    const amount = Number(flow?.amount) || 0
    return sum + (flow?.direction === 'inflow' ? amount : -amount)
  }, 0)
}

function buildConfiguredRows(
  oneTimeFlows,
  recurringFlows,
  instrumentBundles,
  isFlowIncluded,
  options = {}
) {
  const rows = []
  const sortByDate = options.sortByDate !== false

  for (const flow of oneTimeFlows) {
    rows.push({
      id: flow.id,
      type: 'one-time',
      label: flow.category || 'one-time',
      startOrDate: flow.date,
      endOrCount: '-',
      period: '-',
      direction: flow.direction,
      amount: flow.amount,
      category: flow.category || 'general',
      included: isFlowIncluded(flow.id)
    })
  }

  for (const flow of recurringFlows) {
    const totalAmount = computeRecurringLifetimeTotal(flow)
    rows.push({
      id: flow.id,
      type: 'recurring',
      label: flow.category || 'recurring',
      startOrDate: flow.startDate,
      endOrCount: flow.endDate || (flow.occurrences ? `count: ${flow.occurrences}` : '-'),
      period: flow.period,
      direction: flow.direction,
      amount: flow.amount,
      totalAmount,
      category: flow.category || 'general',
      included: isFlowIncluded(flow.id)
    })
  }

  for (const bundle of instrumentBundles) {
    const generatedFlows = Array.isArray(bundle.generatedFlows) ? bundle.generatedFlows : []
    const sourceFlows = Array.isArray(bundle.config?.lifecycleSourceFlows)
      ? bundle.config.lifecycleSourceFlows
      : []
    const sourcePurchase = sourceFlows.find((flow) => flow?.direction === 'outflow') || null
    const configPurchaseDate = String(
      bundle.config?.purchaseDate ||
        bundle.config?.settlementDate ||
        bundle.config?.transactionDate ||
        ''
    ).trim()
    let firstDate = generatedFlows.length > 0 ? generatedFlows[0].date : '-'
    let lastDate = generatedFlows.length > 0 ? generatedFlows[generatedFlows.length - 1].date : '-'
    if (firstDate === '-' || !firstDate) {
      firstDate =
        configPurchaseDate ||
        (sourcePurchase?.date ? String(sourcePurchase.date) : '') ||
        '-'
    }
    if (lastDate === '-' || !lastDate) {
      lastDate = firstDate
    }
    const totalAmount = signedFlowSum(generatedFlows)
    const isPeriodicInstrument =
      bundle.instrumentType === 'salary' || bundle.instrumentType === 'subscription'
    const isSaleLeg = String(bundle.config?.legKind || '') === 'premature-sale'
    const saleSettleDate =
      bundle.config?.saleSettleDate || bundle.config?.saleDate || null
    const remainingFace =
      bundle.config?.remainingFaceHuf != null ? Number(bundle.config.remainingFaceHuf) : null
    const originalFace = Number(bundle.config?.principal ?? bundle.config?.faceValue)
    const prematureSold =
      Boolean(saleSettleDate) &&
      bundle.instrumentType === 'investment' &&
      (isSaleLeg ||
        (remainingFace != null && remainingFace <= 0) ||
        // Legacy ADR 0058 inline whole-sale on the buy bundle.
        (!isSaleLeg && remainingFace == null && Boolean(bundle.config?.saleSettleDate || bundle.config?.saleDate)))
    // ADR 0058 whole-bundle sale (no rem-face stamp): characteristic = stored net P/L.
    // ADR 0059 buy/sell legs: buy uses remaining schedule sum (or purchase cost if emptied);
    // never substitute buy netProfitLossHuf — that is remaining-lifecycle residue and reads as 0
    // after a full exit while the sell leg already carries proceeds.
    const legacyWholeBundleSold =
      prematureSold && !isSaleLeg && remainingFace == null && bundle.config?.netProfitLossHuf != null
    let periodAmount
    if (isPeriodicInstrument) {
      periodAmount = Number(bundle.config?.amount) || Number(generatedFlows[0]?.amount) || 0
    } else if (isSaleLeg && bundle.config?.saleProceedsHuf != null) {
      periodAmount = Number(bundle.config.saleProceedsHuf)
    } else if (legacyWholeBundleSold) {
      periodAmount = Number(bundle.config.netProfitLossHuf)
    } else if (generatedFlows.length > 0) {
      periodAmount = totalAmount
    } else {
      periodAmount = sourcePurchase ? -Math.abs(Number(sourcePurchase.amount) || 0) : totalAmount
    }
    const saleFace = Number(bundle.config?.saleFaceHuf)
    const endOrCount = isSaleLeg
      ? `Sold ${saleSettleDate || '-'} · face ${
          Number.isFinite(saleFace) ? saleFace : '?'
        } (${generatedFlows.length} flows)`
      : remainingFace != null && remainingFace > 0 && remainingFace < Number(bundle.config?.principal || Infinity)
        ? `${lastDate} · rem ${remainingFace} (${generatedFlows.length} flows)`
        : prematureSold
          ? `Sold ${saleSettleDate} (${generatedFlows.length} flows)`
          : `${lastDate} (${generatedFlows.length} flows)`

    rows.push({
      id: bundle.id,
      type: isSaleLeg ? 'investment-sale' : bundle.instrumentType,
      label: bundle.label || bundle.config?.label || bundle.instrumentType,
      startOrDate: firstDate,
      endOrCount,
      period:
        bundle.instrumentType === 'salary'
          ? bundle.config?.scheduleMode || 'custom-monthly-working-day'
          : bundle.config?.period || '-',
      direction: isSaleLeg || prematureSold || legacyWholeBundleSold || Number(periodAmount) < 0
        ? Number(periodAmount) < 0
          ? 'outflow'
          : 'inflow'
        : generatedFlows[0]?.direction || '-',
      amount: periodAmount,
      totalAmount: isPeriodicInstrument ? totalAmount : undefined,
      category: generatedFlows[0]?.category || bundle.instrumentType,
      included: isFlowIncluded(bundle.id),
      prematureSold,
      isSaleLeg,
      saleSettleDate: saleSettleDate || undefined,
      saleFaceHuf: Number.isFinite(saleFace) ? saleFace : undefined,
      remainingFaceHuf: remainingFace,
      originalFaceHuf: Number.isFinite(originalFace) && originalFace > 0 ? originalFace : undefined
    })
  }

  if (sortByDate) {
    rows.sort((a, b) => String(a.startOrDate).localeCompare(String(b.startOrDate)))
  }

  return rows
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function bindRowActions(root, rowData, handlers) {
  const {
    onToggleInclude,
    onDuplicateItem,
    onEditOneTime,
    onDeleteOneTime,
    onEditRecurring,
    onDeleteRecurring,
    onEditInstrument,
    onDeleteInstrument
  } = handlers

  root.querySelector('.action-toggle-include')?.addEventListener('click', () => {
    onToggleInclude(rowData.id, !rowData.included)
  })

  root.querySelector('.action-duplicate')?.addEventListener('click', () => {
    onDuplicateItem?.(rowData.id, rowData.type)
  })

  root.querySelector('.action-edit')?.addEventListener('click', () => {
    if (rowData.type === 'one-time') {
      onEditOneTime(rowData.id)
    } else if (rowData.type === 'recurring') {
      onEditRecurring(rowData.id)
    } else {
      onEditInstrument(rowData.id)
    }
  })

  root.querySelector('.action-delete')?.addEventListener('click', () => {
    if (rowData.type === 'one-time') {
      onDeleteOneTime(rowData.id)
    } else if (rowData.type === 'recurring') {
      onDeleteRecurring(rowData.id)
    } else {
      onDeleteInstrument(rowData.id)
    }
  })
}

function includeToggleCopy(rowData, { folderExcluded = false } = {}) {
  if (folderExcluded) {
    if (rowData.included) {
      return {
        label: 'Item included, but folder is excluded from cumulative summary',
        title: 'Folder exclude gates this item off the chart. Toggle item include, or include the folder.'
      }
    }
    return {
      label: 'Item excluded; folder is also excluded from cumulative summary',
      title: 'Item and folder are both excluded from the chart. Include the folder and this item to show it.'
    }
  }

  if (rowData.included) {
    return {
      label: 'Exclude from cumulative summary',
      title: 'Exclude from cumulative summary'
    }
  }

  return {
    label: 'Include in cumulative summary',
    title: 'Include in cumulative summary'
  }
}

function renderActionButtons(rowData, { folderExcluded = false } = {}) {
  const includeCopy = includeToggleCopy(rowData, { folderExcluded })
  return `
    <div class="row-actions">
      <button
        class="icon-button action-toggle-include ${rowData.included ? 'is-active' : ''}"
        data-id="${rowData.id}"
        data-type="${rowData.type}"
        type="button"
        aria-label="${escapeHtml(includeCopy.label)}"
        title="${escapeHtml(includeCopy.title)}"
      >${renderActionIcon('include', rowData.included)}</button>
      <button
        class="icon-button action-duplicate"
        data-id="${rowData.id}"
        data-type="${rowData.type}"
        type="button"
        aria-label="Duplicate cash flow"
        title="Duplicate cash flow"
      >${renderActionIcon('duplicate')}</button>
      <button
        class="icon-button action-edit"
        data-id="${rowData.id}"
        data-type="${rowData.type}"
        type="button"
        aria-label="Edit cash flow"
        title="Edit cash flow"
      >${renderActionIcon('edit')}</button>
      <button
        class="icon-button danger action-delete"
        data-id="${rowData.id}"
        data-type="${rowData.type}"
        type="button"
        aria-label="Delete cash flow"
        title="Delete cash flow"
      >${renderActionIcon('delete')}</button>
    </div>
  `
}

function formatSignedAmount(amount, direction, { fractionDigits = LIST_AMOUNT_FRACTION_DIGITS } = {}) {
  const absolute = formatMoneyAmount(Math.abs(Number(amount) || 0), { fractionDigits })
  if (direction === 'outflow' || (typeof amount === 'number' && amount < 0)) {
    return `−${absolute}`
  }

  if (direction === 'inflow') {
    return `+${absolute}`
  }

  return absolute
}

function formatAmountStack(rowData) {
  const primary = formatSignedAmount(rowData.amount, rowData.direction)
  if (rowData.totalAmount === undefined || rowData.totalAmount === null) {
    return { primary, total: null }
  }

  const totalDirection =
    Number(rowData.totalAmount) < 0
      ? 'outflow'
      : Number(rowData.totalAmount) > 0
        ? 'inflow'
        : rowData.direction
  const total = `∑ ${formatSignedAmount(rowData.totalAmount, totalDirection)}`
  return { primary, total }
}

function renderAmountCell(rowData) {
  const stack = formatAmountStack(rowData)
  if (!stack.total) {
    return escapeHtml(stack.primary)
  }
  return `<span class="amount-stack"><span class="amount-primary">${escapeHtml(stack.primary)}</span><span class="amount-total">${escapeHtml(stack.total)}</span></span>`
}

function renderCardAmount(rowData) {
  const stack = formatAmountStack(rowData)
  const amountClass =
    rowData.direction === 'outflow' || Number(rowData.amount) < 0 ? 'is-outflow' : 'is-inflow'
  const totalClass =
    Number(rowData.totalAmount) < 0
      ? 'is-outflow'
      : Number(rowData.totalAmount) > 0
        ? 'is-inflow'
        : amountClass

  if (!stack.total) {
    return `<p class="flow-card-amount ${amountClass}">${escapeHtml(stack.primary)}</p>`
  }

  return `
    <div class="flow-card-amount-stack">
      <p class="flow-card-amount ${amountClass}">${escapeHtml(stack.primary)}</p>
      <p class="flow-card-amount-total ${totalClass}">${escapeHtml(stack.total)}</p>
    </div>
  `
}

function formatDateSummary(rowData) {
  if (rowData.prematureSold && rowData.saleSettleDate) {
    return `${rowData.startOrDate} → Sold ${rowData.saleSettleDate}`
  }
  if (rowData.endOrCount && rowData.endOrCount !== '-') {
    return `${rowData.startOrDate} → ${rowData.endOrCount}`
  }

  return String(rowData.startOrDate || '—')
}

function resolveOutline(options) {
  if (Array.isArray(options.outline)) {
    return options.outline
  }

  const {
    oneTimeFlows,
    recurringFlows,
    instrumentBundles,
    isFlowIncluded,
    listStatus
  } = options

  const rows = buildConfiguredRows(
    oneTimeFlows,
    recurringFlows,
    instrumentBundles,
    isFlowIncluded,
    { sortByDate: !listStatus || !listStatus.rootOrder?.length }
  )

  if (!listStatus) {
    return rows.map((row) => ({ type: 'item', row }))
  }

  const rowsById = new Map(rows.map((row) => [row.id, row]))
  return buildListOutline(listStatus, rowsById)
}

function bindFolderActions(root, folder, handlers) {
  root.querySelector('.action-toggle-folder')?.addEventListener('click', () => {
    handlers.onToggleFolder?.(folder.id, !folder.collapsed)
  })

  root.querySelector('.action-toggle-folder-include')?.addEventListener('click', () => {
    handlers.onToggleFolderInclude?.(folder.id, !folder.included)
  })

  root.querySelector('.action-duplicate-folder')?.addEventListener('click', () => {
    handlers.onDuplicateFolder?.(folder.id)
  })

  root.querySelector('.action-rename-folder')?.addEventListener('click', () => {
    const nextName = window.prompt('Folder name', folder.name)
    if (nextName === null) {
      return
    }
    handlers.onRenameFolder?.(folder.id, nextName)
  })

  root.querySelector('.action-delete-folder')?.addEventListener('click', () => {
    if (!window.confirm(`Delete folder “${folder.name}”? Items move back to the root list.`)) {
      return
    }
    handlers.onDeleteFolder?.(folder.id)
  })
}

function renderFolderActionButtons(folder) {
  const included = folder.included !== false
  const editBlock = folder.collapsed
    ? ''
    : `
      <button class="icon-button action-rename-folder" type="button" aria-label="Rename folder" title="Rename folder">${renderActionIcon('edit')}</button>
      <button class="icon-button danger action-delete-folder" type="button" aria-label="Delete folder" title="Delete folder">${renderActionIcon('delete')}</button>
    `

  return `
    <div class="folder-edit-row">
      <button
        class="icon-button action-toggle-folder-include ${included ? 'is-active' : ''}"
        type="button"
        aria-label="${included ? 'Exclude folder from cumulative summary' : 'Include folder in cumulative summary'}"
        title="${included ? 'Exclude folder from cumulative summary' : 'Include folder in cumulative summary'}"
      >${renderActionIcon('include', included)}</button>
      <button class="icon-button action-duplicate-folder" type="button" aria-label="Duplicate folder" title="Duplicate folder">${renderActionIcon('duplicate')}</button>
      ${editBlock}
    </div>
  `
}

function appendItemTableRow(tbody, rowData, handlers, dnd, meta = {}) {
  const row = document.createElement('tr')
  const nestedClass = meta.nested ? ' is-nested' : ''
  const folderExcludedClass = meta.folderExcluded ? ' is-folder-excluded' : ''
  row.className = `flow-item-row${nestedClass}${folderExcludedClass}`
  row.dataset.id = rowData.id
  row.dataset.itemId = rowData.id
  if (meta.folderId) {
    row.dataset.folderId = meta.folderId
    row.dataset.dropTarget = 'folder-item'
    row.dataset.dropIndex = String(meta.index ?? 0)
  } else {
    row.dataset.dropTarget = 'root'
    row.dataset.dropIndex = String(meta.index ?? 0)
  }

  row.innerHTML = `
      <td>${escapeHtml(rowData.type)}</td>
      <td>${escapeHtml(rowData.startOrDate)}</td>
      <td>${escapeHtml(rowData.endOrCount)}</td>
      <td>${escapeHtml(rowData.period)}</td>
      <td>${escapeHtml(rowData.direction)}</td>
      <td>${renderAmountCell(rowData)}</td>
      <td>${escapeHtml(rowData.category)}</td>
      <td class="action-col">
        ${renderActionButtons(rowData, { folderExcluded: Boolean(meta.folderExcluded) })}
      </td>
    `

  bindRowActions(row, rowData, handlers)
  if (dnd?.enabled) {
    bindDraggable(row, { kind: 'item', id: rowData.id }, dnd.onDrop, dnd.root)
  }
  tbody.appendChild(row)
}

function appendFolderTableRows(tbody, folderEntry, handlers, dnd, rootIndex) {
  const { folder, items } = folderEntry
  const header = document.createElement('tr')
  header.className = `flow-folder-row ${folder.collapsed ? 'is-collapsed' : 'is-expanded'}`
  header.dataset.folderId = folder.id
  header.dataset.dropTarget = 'folder'
  header.dataset.dropIndex = String(items.length)
  header.dataset.rootIndex = String(rootIndex)

  header.innerHTML = `
    <td colspan="8">
      <div class="folder-header">
        <button class="folder-toggle action-toggle-folder" type="button" aria-expanded="${folder.collapsed ? 'false' : 'true'}" aria-label="${folder.collapsed ? 'Expand folder' : 'Collapse folder'}">
          <span class="folder-chevron" aria-hidden="true">${folder.collapsed ? '▶' : '▼'}</span>
          <span class="folder-name">${escapeHtml(folder.name)}</span>
        </button>
        ${renderFolderActionButtons(folder)}
      </div>
    </td>
  `

  bindFolderActions(header, folder, handlers)
  const folderHeader = header.querySelector('.folder-header')
  if (dnd?.enabled && folderHeader) {
    bindDraggable(folderHeader, { kind: 'folder', id: folder.id }, dnd.onDrop, dnd.root)
  }
  tbody.appendChild(header)

  if (!folder.collapsed) {
    const folderExcluded = folder.included === false
    items.forEach((rowData, index) => {
      appendItemTableRow(tbody, rowData, handlers, dnd, {
        nested: true,
        folderId: folder.id,
        folderExcluded,
        index
      })
    })
    ;(folderEntry.children || []).forEach((childEntry, index) => {
      if (isSecurityPositionFolder(childEntry.folder)) {
        appendSecurityPositionTableRows(tbody, childEntry, handlers, dnd, rootIndex, {
          nested: true,
          parentFolderId: folder.id,
          index,
          folderExcluded
        })
      }
    })
  }
}

function renderConfiguredTable(options) {
  const { tableBody: tbody, outline, handlers, dnd } = options
  if (!tbody) {
    return
  }

  tbody.innerHTML = ''

  if (!outline.length) {
    const row = document.createElement('tr')
    const cell = document.createElement('td')
    cell.colSpan = 8
    cell.textContent = 'No cash flows configured yet.'
    row.appendChild(cell)
    tbody.appendChild(row)
    return
  }

  outline.forEach((entry, rootIndex) => {
    if (entry.type === 'folder') {
      if (isSecurityPositionFolder(entry.folder)) {
        appendSecurityPositionTableRows(tbody, entry, handlers, dnd, rootIndex)
        return
      }
      appendFolderTableRows(tbody, entry, handlers, dnd, rootIndex)
      return
    }

    appendItemTableRow(tbody, entry.row, handlers, dnd, { index: rootIndex })
  })
}

function appendItemCard(container, rowData, handlers, dnd, meta = {}) {
  const card = document.createElement('article')
  const nestedClass = meta.nested ? ' is-nested' : ''
  const folderExcludedClass = meta.folderExcluded ? ' is-folder-excluded' : ''
  card.className = `flow-card${nestedClass}${folderExcludedClass}`
  card.dataset.id = rowData.id
  card.dataset.type = rowData.type
  card.dataset.itemId = rowData.id
  if (meta.folderId) {
    card.dataset.folderId = meta.folderId
    card.dataset.dropTarget = 'folder-item'
    card.dataset.dropIndex = String(meta.index ?? 0)
  } else {
    card.dataset.dropTarget = 'root'
    card.dataset.dropIndex = String(meta.index ?? 0)
  }

  card.innerHTML = `
      <div class="flow-card-top">
        <div class="flow-card-heading">
          <span class="flow-card-type">${escapeHtml(rowData.type)}</span>
          <h4 class="flow-card-title">${escapeHtml(rowData.label)}</h4>
        </div>
        ${renderCardAmount(rowData)}
      </div>
      <p class="flow-card-meta">${escapeHtml(formatDateSummary(rowData))}</p>
      <div class="flow-card-actions">
        ${renderActionButtons(rowData, { folderExcluded: Boolean(meta.folderExcluded) })}
      </div>
    `

  bindRowActions(card, rowData, handlers)
  if (dnd?.enabled) {
    bindDraggable(card, { kind: 'item', id: rowData.id }, dnd.onDrop, dnd.root)
  }
  container.appendChild(card)
}

function appendFolderCard(container, folderEntry, handlers, dnd, rootIndex) {
  const { folder, items } = folderEntry
  const block = document.createElement('section')
  block.className = `flow-folder-card ${folder.collapsed ? 'is-collapsed' : 'is-expanded'}`
  block.dataset.folderId = folder.id
  block.dataset.dropTarget = 'folder'
  block.dataset.dropIndex = String(items.length)
  block.dataset.rootIndex = String(rootIndex)

  block.innerHTML = `
    <div class="folder-header">
      <button class="folder-toggle action-toggle-folder" type="button" aria-expanded="${folder.collapsed ? 'false' : 'true'}" aria-label="${folder.collapsed ? 'Expand folder' : 'Collapse folder'}">
        <span class="folder-chevron" aria-hidden="true">${folder.collapsed ? '▶' : '▼'}</span>
        <span class="folder-name">${escapeHtml(folder.name)}</span>
      </button>
      ${renderFolderActionButtons(folder)}
    </div>
    <div class="folder-children"></div>
  `

  bindFolderActions(block, folder, handlers)
  const header = block.querySelector('.folder-header')
  if (dnd?.enabled && header) {
    // Bind the header only — nesting draggable on the section breaks child card drags
    // and can leave ghost clones stranded after release.
    bindDraggable(header, { kind: 'folder', id: folder.id }, dnd.onDrop, dnd.root)
  }

  const children = block.querySelector('.folder-children')
  if (!folder.collapsed) {
    const folderExcluded = folder.included === false
    items.forEach((rowData, index) => {
      appendItemCard(children, rowData, handlers, dnd, {
        nested: true,
        folderId: folder.id,
        folderExcluded,
        index
      })
    })
    ;(folderEntry.children || []).forEach((childEntry, index) => {
      if (isSecurityPositionFolder(childEntry.folder)) {
        appendSecurityPositionCard(children, childEntry, handlers, dnd, rootIndex, {
          nested: true,
          parentFolderId: folder.id,
          index,
          folderExcluded
        })
      }
    })
  }

  container.appendChild(block)
}

function renderConfiguredCards(options) {
  const { cardsContainer: container, outline, handlers, dnd } = options
  if (!container) {
    return
  }

  container.innerHTML = ''

  if (!outline.length) {
    const empty = document.createElement('div')
    empty.className = 'flow-card-empty'
    empty.textContent = 'No cash flows configured yet.'
    container.appendChild(empty)
    return
  }

  outline.forEach((entry, rootIndex) => {
    if (entry.type === 'folder') {
      if (isSecurityPositionFolder(entry.folder)) {
        appendSecurityPositionCard(container, entry, handlers, dnd, rootIndex)
        return
      }
      appendFolderCard(container, entry, handlers, dnd, rootIndex)
      return
    }

    appendItemCard(container, entry.row, handlers, dnd, { index: rootIndex })
  })
}

function renderConfiguredLists(options) {
  const {
    oneTimeFlows,
    recurringFlows,
    instrumentBundles,
    tableBody,
    cardsContainer,
    isFlowIncluded,
    listStatus,
    outline: providedOutline,
    onToggleInclude,
    onEditOneTime,
    onDeleteOneTime,
    onEditRecurring,
    onDeleteRecurring,
    onEditInstrument,
    onDeleteInstrument,
    onToggleFolder,
    onRenameFolder,
    onDeleteFolder,
    onListDrop
  } = options

  const handlers = {
    onToggleInclude,
    onDuplicateItem: options.onDuplicateItem,
    onEditOneTime,
    onDeleteOneTime,
    onEditRecurring,
    onDeleteRecurring,
    onEditInstrument,
    onDeleteInstrument,
    onToggleFolder,
    onToggleFolderInclude: options.onToggleFolderInclude,
    onDuplicateFolder: options.onDuplicateFolder,
    onEditSecurityPosition: options.onEditSecurityPosition,
    onDeleteSecurityPosition: options.onDeleteSecurityPosition,
    onRenameFolder,
    onDeleteFolder
  }

  const isFolderIncluded =
    typeof options.isFolderIncluded === 'function' ? options.isFolderIncluded : () => true

  const rawOutline =
    providedOutline ||
    resolveOutline({
      oneTimeFlows,
      recurringFlows,
      instrumentBundles,
      isFlowIncluded,
      listStatus
    })

  const outline = rawOutline.map((entry) => {
    if (entry.type !== 'folder') {
      return entry
    }
    return {
      ...entry,
      folder: {
        ...entry.folder,
        included: isFolderIncluded(entry.folder.id)
      }
    }
  })

  const dndRoot =
    cardsContainer?.closest('#configured-section') ||
    tableBody?.closest('#configured-section') ||
    cardsContainer?.parentElement ||
    tableBody?.parentElement
  const dnd = {
    enabled: typeof onListDrop === 'function',
    onDrop: onListDrop,
    root: dndRoot
  }

  // Drop handlers re-render this list; purge any prior ghost/dragging state first.
  cancelActiveListDrag(dndRoot)

  if (dnd.enabled && dndRoot) {
    bindDropSurface(dndRoot, onListDrop)
  }

  renderConfiguredTable({ tableBody, outline, handlers, dnd })
  renderConfiguredCards({ cardsContainer, outline, handlers, dnd })
}

function renderActionIcon(type, included = false) {
  if (type === 'edit') {
    return '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 11.5 3.4 9.1 10.9 1.6a1.5 1.5 0 0 1 2.1 0l1.4 1.4a1.5 1.5 0 0 1 0 2.1L6.9 12.6 4.5 13z" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M9.8 2.7 13.3 6.2" stroke-width="1.4" stroke-linecap="round"/></svg>'
  }

  if (type === 'delete') {
    return '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 4h11" stroke-width="1.4" stroke-linecap="round"/><path d="M6 1.8h4" stroke-width="1.4" stroke-linecap="round"/><path d="M4 4l.7 9.2a1 1 0 0 0 1 .8h4.6a1 1 0 0 0 1-.8L12 4" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M6.5 6.4v5" stroke-width="1.4" stroke-linecap="round"/><path d="M9.5 6.4v5" stroke-width="1.4" stroke-linecap="round"/></svg>'
  }

  if (type === 'duplicate') {
    return '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.2" stroke-width="1.4"/><path d="M3.5 10.5V3.5A1 1 0 0 1 4.5 2.5h7" stroke-width="1.4" stroke-linecap="round"/></svg>'
  }

  if (included) {
    return '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M1.4 8s2.4-4.4 6.6-4.4S14.6 8 14.6 8s-2.4 4.4-6.6 4.4S1.4 8 1.4 8Z" stroke-width="1.4" stroke-linejoin="round"/><circle cx="8" cy="8" r="2" stroke-width="1.4"/></svg>'
  }

  return '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M1.4 8s2.4-4.4 6.6-4.4S14.6 8 14.6 8s-2.4 4.4-6.6 4.4S1.4 8 1.4 8Z" stroke-width="1.4" stroke-linejoin="round"/><circle cx="8" cy="8" r="2" stroke-width="1.4"/><path d="M2.2 13.8 13.8 2.2" stroke-width="1.4" stroke-linecap="round"/></svg>'
}

export {
  buildConfiguredRows,
  renderConfiguredTable,
  renderConfiguredCards,
  renderConfiguredLists,
  renderActionIcon,
  formatSignedAmount
}
