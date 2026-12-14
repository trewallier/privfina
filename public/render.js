import { formatMoneyAmount } from './controller/money-format.js'
import {
  computeAdaptiveXTicks,
  computeNiceYTicks,
  estimateTextWidth,
  filterSeriesToViewport,
  isViewportFull,
  seriesTimeDomain,
  yExtentForSeries
} from './controller/chart-viewport.js'
import { buildListOutline } from './list-status.js'
import { bindDraggable, bindDropSurface, cancelActiveListDrag } from './list-dnd.js'
import { computeRecurringLifetimeTotal } from './recurrence.js'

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
    const firstDate = generatedFlows.length > 0 ? generatedFlows[0].date : '-'
    const lastDate = generatedFlows.length > 0 ? generatedFlows[generatedFlows.length - 1].date : '-'
    const totalAmount = signedFlowSum(generatedFlows)
    const isPeriodicInstrument =
      bundle.instrumentType === 'salary' || bundle.instrumentType === 'subscription'
    const periodAmount = isPeriodicInstrument
      ? Number(bundle.config?.amount) || Number(generatedFlows[0]?.amount) || 0
      : totalAmount

    rows.push({
      id: bundle.id,
      type: bundle.instrumentType,
      label: bundle.label || bundle.config?.label || bundle.instrumentType,
      startOrDate: firstDate,
      endOrCount: `${lastDate} (${generatedFlows.length} flows)`,
      period:
        bundle.instrumentType === 'salary'
          ? bundle.config?.scheduleMode || 'custom-monthly-working-day'
          : bundle.config?.period || '-',
      direction: generatedFlows[0]?.direction || '-',
      amount: isPeriodicInstrument ? periodAmount : totalAmount,
      totalAmount: isPeriodicInstrument ? totalAmount : undefined,
      category: generatedFlows[0]?.category || bundle.instrumentType,
      included: isFlowIncluded(bundle.id)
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

function formatAxisAmount(value) {
  return formatMoneyAmount(value, { fractionDigits: 2 })
}

function formatAxisPercent(value) {
  if (value == null || value === '') {
    return '—'
  }
  const number = Number(value)
  if (!Number.isFinite(number)) {
    return '—'
  }
  return `${number.toFixed(2)}%`
}

function formatDateLabel(isoDate, { compact = false } = {}) {
  const [year, month, day] = isoDate.split('-').map((value) => Number(value))
  const parsed = new Date(Date.UTC(year, month - 1, day))
  if (compact) {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: '2-digit',
      timeZone: 'UTC'
    }).format(parsed)
  }
  return new Intl.DateTimeFormat(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    timeZone: 'UTC'
  }).format(parsed)
}

function formatTimestampLabel(timestamp, { compact = false } = {}) {
  return formatDateLabel(new Date(timestamp).toISOString().slice(0, 10), { compact })
}

function downsampleSeriesForChart(series, maxPoints = 900) {
  if (series.length <= maxPoints || maxPoints < 2) {
    return series
  }

  const sampled = []
  const step = Math.ceil((series.length - 1) / (maxPoints - 1))
  for (let index = 0; index < series.length; index += step) {
    sampled.push(series[index])
  }

  const last = series[series.length - 1]
  if (sampled[sampled.length - 1] !== last) {
    sampled.push(last)
  }

  return sampled
}

/**
 * Re-insert pinned ISO days from `sourceSeries` into a sampled series so solid/dashed
 * joins at observation frontiers stay continuous after downsampling (ADR 0052).
 */
function pinDatesIntoSampledSeries(sampled, sourceSeries, datesToPin) {
  const pins = Array.isArray(datesToPin)
    ? datesToPin.map((date) => String(date || '')).filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    : []
  if (!pins.length || !Array.isArray(sampled) || !Array.isArray(sourceSeries)) {
    return sampled
  }
  const have = new Set(sampled.map((point) => String(point?.date || '')))
  const byDate = new Map()
  for (const point of sourceSeries) {
    const date = String(point?.date || '')
    if (date && !byDate.has(date)) {
      byDate.set(date, point)
    }
  }
  const extra = []
  for (const date of pins) {
    if (have.has(date)) {
      continue
    }
    const point = byDate.get(date)
    if (point) {
      extra.push(point)
      have.add(date)
    }
  }
  if (!extra.length) {
    return sampled
  }
  return [...sampled, ...extra].sort((a, b) => String(a.date).localeCompare(String(b.date)))
}

function readPointValue(point, valueKey = 'cumulativeTotal') {
  if (!point) {
    return null
  }
  const raw = point[valueKey]
  if (raw == null || !Number.isFinite(Number(raw))) {
    return null
  }
  return Number(raw)
}

function buildHoldPath(series, xScale, yScale, valueKey = 'cumulativeTotal') {
  if (!series.length) {
    return ''
  }

  let path = ''
  let drawing = false
  for (const point of series) {
    const value = readPointValue(point, valueKey)
    if (value == null) {
      drawing = false
      continue
    }
    const currentX = xScale(new Date(point.date).getTime())
    const currentY = yScale(value)
    if (!drawing) {
      path += `${path ? ' ' : ''}M ${currentX} ${currentY}`
      drawing = true
    } else {
      path += ` H ${currentX} V ${currentY}`
    }
  }

  return path
}

function buildLinearPath(series, xScale, yScale, valueKey = 'cumulativeTotal') {
  if (!series.length) {
    return ''
  }

  let path = ''
  let drawing = false
  for (const point of series) {
    const value = readPointValue(point, valueKey)
    if (value == null) {
      drawing = false
      continue
    }
    const currentX = xScale(new Date(point.date).getTime())
    const currentY = yScale(value)
    if (!drawing) {
      path += `${path ? ' ' : ''}M ${currentX} ${currentY}`
      drawing = true
    } else {
      path += ` L ${currentX} ${currentY}`
    }
  }

  return path
}

function buildSeriesPath(series, xScale, yScale, valueKey, pathStyle = 'hold') {
  if (pathStyle === 'linear') {
    return buildLinearPath(series, xScale, yScale, valueKey)
  }
  return buildHoldPath(series, xScale, yScale, valueKey)
}

function buildHoldAreaPath(series, xScale, yScale, baselineY, xMin, xMax, valueKey = 'cumulativeTotal') {
  if (!series.length) {
    return ''
  }
  const line = buildHoldPath(series, xScale, yScale, valueKey)
  if (!line) {
    return ''
  }
  const last = series[series.length - 1]
  const lastX = xScale(Math.min(xMax, new Date(last.date).getTime()))
  const firstX = xScale(Math.max(xMin, new Date(series[0].date).getTime()))
  return `${line} L ${lastX} ${baselineY} L ${firstX} ${baselineY} Z`
}

function updateChartCrosshair(container, crosshair, layout) {
  if (!container || !container.querySelector) {
    return
  }
  const lineX = container.querySelector('.chart-crosshair-x')
  const lineY = container.querySelector('.chart-crosshair-y')
  const point = container.querySelector('.chart-crosshair-point')
  const tooltip = container.querySelector('.chart-tooltip')
  if (!lineX || !lineY || !point || !tooltip || !layout) {
    return
  }

  if (!crosshair || !crosshair.date) {
    lineX.setAttribute('visibility', 'hidden')
    lineY.setAttribute('visibility', 'hidden')
    point.setAttribute('visibility', 'hidden')
    tooltip.hidden = true
    tooltip.textContent = ''
    return
  }

  const valueKey = crosshair.valueKey || layout.valueKey || 'cumulativeTotal'
  const formatY = typeof layout.formatY === 'function' ? layout.formatY : formatAxisAmount
  const fromValues =
    crosshair.values &&
    crosshair.values[valueKey] != null &&
    Number.isFinite(Number(crosshair.values[valueKey]))
      ? Number(crosshair.values[valueKey])
      : null
  const yValue =
    fromValues != null
      ? fromValues
      : crosshair[valueKey] != null && Number.isFinite(Number(crosshair[valueKey]))
        ? Number(crosshair[valueKey])
        : Number(crosshair.cumulativeTotal)

  const cx =
    layout.maxTime === layout.minTime
      ? layout.leftPad + layout.plotWidth / 2
      : layout.leftPad +
        ((new Date(crosshair.date).getTime() - layout.minTime) /
          (layout.maxTime - layout.minTime)) *
          layout.plotWidth
  const cy =
    layout.yMax === layout.yMin || !Number.isFinite(yValue)
      ? layout.topPad + layout.plotHeight / 2
      : layout.topPad + ((layout.yMax - yValue) / (layout.yMax - layout.yMin)) * layout.plotHeight

  lineX.setAttribute('x1', String(cx))
  lineX.setAttribute('x2', String(cx))
  lineX.setAttribute('y1', String(layout.topPad))
  lineX.setAttribute('y2', String(layout.plotBottom))
  lineX.setAttribute('visibility', 'visible')

  lineY.setAttribute('x1', String(layout.leftPad))
  lineY.setAttribute('x2', String(layout.plotRight))
  lineY.setAttribute('y1', String(cy))
  lineY.setAttribute('y2', String(cy))
  lineY.setAttribute('visibility', 'visible')

  point.setAttribute('cx', String(cx))
  point.setAttribute('cy', String(cy))
  point.setAttribute('visibility', 'visible')

  // dayDelta stays on money formatting — it is a cash-flow day change, not a Y-axis unit.
  const delta =
    crosshair.dayDelta !== null && crosshair.dayDelta !== undefined
      ? ` · day ${formatAxisAmount(crosshair.dayDelta)}`
      : ''
  const tooltipText =
    typeof crosshair.tooltipText === 'string' && crosshair.tooltipText
      ? crosshair.tooltipText
      : `${formatDateLabel(crosshair.date)} · ${formatY(yValue)}${delta}`
  tooltip.hidden = false
  tooltip.style.left = `${Math.min(layout.width - 12, Math.max(12, cx))}px`
  tooltip.style.top = `${Math.max(8, cy - 36)}px`
  tooltip.textContent = tooltipText
}

function sanitizeCssColor(value, fallback = '#2563eb') {
  const raw = String(value ?? '').trim()
  if (
    /^#[0-9a-fA-F]{3,8}$/.test(raw) ||
    /^rgba?\(\s*[\d.%\s,]+\s*\)$/.test(raw) ||
    /^var\(--[a-zA-Z0-9_-]+\)$/.test(raw)
  ) {
    return raw
  }
  return fallback
}

function readChartThemeColors(root = globalThis.document?.documentElement) {
  // Fallbacks mirror light `:root` `--chart-*` in public/index.html (unit/non-DOM).
  const fallbacks = {
    grid: '#dce4ee',
    axis: '#b0bdce',
    muted: '#5a6a7d',
    series: '#2563eb',
    seriesAlt: '#c2410c',
    seriesPosition: '#0f766e',
    seriesInflation: '#a16207',
    seriesBubor: '#9f1239',
    seriesFill: 'rgba(37, 99, 235, 0.12)',
    crosshair: '#94a3b8',
    zero: '#a8b4c4',
    zeroWarn: '#c0392b',
    pointStroke: '#ffffff'
  }
  if (!root || typeof globalThis.getComputedStyle !== 'function') {
    return fallbacks
  }
  try {
    const styles = globalThis.getComputedStyle(root)
    const read = (name, fallback) => {
      const value = styles.getPropertyValue(name).trim()
      return value || fallback
    }
    return {
      grid: read('--chart-grid', fallbacks.grid),
      axis: read('--chart-axis', fallbacks.axis),
      muted: read('--chart-muted', fallbacks.muted),
      series: read('--chart-series', fallbacks.series),
      seriesAlt: read('--chart-series-alt', fallbacks.seriesAlt),
      seriesPosition: read('--chart-series-position', fallbacks.seriesPosition),
      seriesInflation: read('--chart-series-inflation', fallbacks.seriesInflation),
      seriesBubor: read('--chart-series-bubor', fallbacks.seriesBubor),
      seriesFill: read('--chart-series-fill', fallbacks.seriesFill),
      crosshair: read('--chart-crosshair', fallbacks.crosshair),
      zero: read('--chart-zero', fallbacks.zero),
      zeroWarn: read('--chart-zero-warn', fallbacks.zeroWarn),
      pointStroke: read('--chart-point-stroke', fallbacks.pointStroke)
    }
  } catch {
    return fallbacks
  }
}

function chartLineColorPalette(theme) {
  return [
    theme.series,
    theme.seriesAlt,
    theme.seriesPosition,
    theme.seriesInflation,
    theme.seriesBubor
  ]
}

function resolveChartLines(options, theme) {
  const palette = chartLineColorPalette(theme)
  // Explicit `lines` (including []) wins so callers can hide every series.
  if (Array.isArray(options.lines)) {
    return options.lines.map((line, index) => ({
      key: line.key,
      label: line.label || line.key,
      color: line.color || palette[index] || theme.series,
      ...(line.dashAfterDate ? { dashAfterDate: String(line.dashAfterDate) } : {})
    }))
  }
  return [
    {
      key: options.valueKey || 'cumulativeTotal',
      label: options.title || 'Series',
      color: theme.series
    }
  ]
}

/** Projected overlay segment dash pattern (matches crosshair visual language). */
const SERIES_PROJECTED_DASHARRAY = '4 3'

/**
 * Split a series into observed (date <= frontier) and projected (date >= frontier)
 * windows so hold/linear paths join continuously at the frontier day.
 */
function splitSeriesAtDashFrontier(series, dashAfterDate) {
  if (!dashAfterDate || !Array.isArray(series) || !series.length) {
    return { observed: series, projected: [] }
  }
  const frontier = String(dashAfterDate)
  const observed = []
  const projected = []
  for (const point of series) {
    const date = String(point?.date || '')
    if (!date) {
      continue
    }
    if (date <= frontier) {
      observed.push(point)
    }
    if (date >= frontier) {
      projected.push(point)
    }
  }
  return { observed, projected }
}

function renderChart(series, container, options = {}) {
  const startDate = options.startDate
  const endDate = options.endDate
  const theme = options.themeColors || readChartThemeColors()
  const lines = resolveChartLines(options, theme)
  const valueKeys = lines.map((line) => line.key)
  const primaryKey = valueKeys[0] || 'cumulativeTotal'
  const pathStyle = options.pathStyle === 'linear' ? 'linear' : 'hold'
  const showArea = options.showArea !== undefined ? Boolean(options.showArea) : pathStyle === 'hold'
  const showZeroAxis = options.showZeroAxis !== false
  const includeZero = options.includeZero !== false
  const formatY = typeof options.formatY === 'function' ? options.formatY : formatAxisAmount
  const title = options.title || 'Cumulative total amount'
  const showTitle = options.showTitle !== false
  const ariaLabelPrefix = options.ariaLabel || 'Cumulative cash-flow chart'

  if (!series.length) {
    const rangeMessage = startDate && endDate ? `${startDate} to ${endDate}` : 'the selected date range'
    const message =
      options.emptyMessage ||
      `No cash flows in ${rangeMessage}. Cumulative total remains ${formatAxisAmount(0)}.`
    // Constant HTML shell only; put dynamic text via textContent (CodeQL js/xss-through-dom).
    container.innerHTML = '<div class="empty"></div>'
    container.querySelector('.empty').textContent = message
    return null
  }

  const domain = options.domain || seriesTimeDomain(series)
  const viewport = options.viewport
    ? options.viewport
    : domain
      ? { ...domain }
      : { xMin: 0, xMax: 1 }
  // Filter to the visible window first, then downsample so zoomed views stay dense.
  const visibleRaw = filterSeriesToViewport(series, viewport)
  const frontierDates = lines
    .map((line) => (line.dashAfterDate ? String(line.dashAfterDate) : ''))
    .filter(Boolean)
  const sampledVisible = pinDatesIntoSampledSeries(
    downsampleSeriesForChart(visibleRaw),
    visibleRaw,
    frontierDates
  )
  const fitY = options.fitY !== false
  const width = Math.max(280, Math.floor(options.width || 880))
  const height = Math.max(200, Math.floor(options.height || 300))
  const rightPad = 20
  const topPad = 28
  const bottomPad = 40
  const plotRight = width - rightPad

  const { minTotal, maxTotal } = yExtentForSeries(series, fitY, viewport, {
    valueKeys,
    includeZero
  })
  const yTickValues = computeNiceYTicks(minTotal, maxTotal, 5, { includeZero })
  const yLabelWidths = yTickValues.map((value) => estimateTextWidth(formatY(value), 11))
  const leftPad = Math.max(72, Math.min(128, Math.max(...yLabelWidths, 0) + 16))
  const plotWidth = Math.max(40, plotRight - leftPad)
  const plotBottom = height - bottomPad
  const plotHeight = Math.max(40, plotBottom - topPad)

  const minTime = viewport.xMin
  const maxTime = viewport.xMax
  const yMin = Math.min(minTotal, ...yTickValues)
  const yMax = Math.max(maxTotal, ...yTickValues)

  const xScale = (value) => {
    if (maxTime === minTime) {
      return leftPad + plotWidth / 2
    }
    return leftPad + ((value - minTime) / (maxTime - minTime)) * plotWidth
  }

  const yScale = (value) => {
    if (yMax === yMin) {
      return topPad + plotHeight / 2
    }
    return topPad + ((yMax - value) / (yMax - yMin)) * plotHeight
  }

  const plotSeries = []
  if (sampledVisible.length) {
    const first = sampledVisible[0]
    const firstEdge = { ...first }
    firstEdge.date = new Date(Math.max(minTime, new Date(first.date).getTime()))
      .toISOString()
      .slice(0, 10)
    plotSeries.push(firstEdge)
    for (let index = 1; index < sampledVisible.length; index += 1) {
      plotSeries.push(sampledVisible[index])
    }
    const last = sampledVisible[sampledVisible.length - 1]
    const lastTime = new Date(last.date).getTime()
    if (lastTime < maxTime) {
      plotSeries.push({
        ...last,
        date: new Date(maxTime).toISOString().slice(0, 10)
      })
    }
  }

  const zeroY = yScale(0)
  const areaPath =
    showArea && lines.length === 1
      ? buildHoldAreaPath(plotSeries, xScale, yScale, zeroY, minTime, maxTime, primaryKey)
      : ''
  const lineMarkup = lines
    .map((line) => {
      const stroke = sanitizeCssColor(line.color, theme.series)
      const keyAttr = escapeHtml(line.key)
      const dashAfterDate = line.dashAfterDate ? String(line.dashAfterDate) : ''
      if (!dashAfterDate) {
        const path = buildSeriesPath(plotSeries, xScale, yScale, line.key, pathStyle)
        if (!path) {
          return ''
        }
        return `<path class="series-line" data-series-key="${keyAttr}" d="${path}" fill="none" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round" />`
      }
      const { observed, projected } = splitSeriesAtDashFrontier(plotSeries, dashAfterDate)
      const solidPath = buildSeriesPath(observed, xScale, yScale, line.key, pathStyle)
      const dashedPath = buildSeriesPath(projected, xScale, yScale, line.key, pathStyle)
      const parts = []
      if (solidPath) {
        parts.push(
          `<path class="series-line" data-series-key="${keyAttr}" data-series-segment="observed" d="${solidPath}" fill="none" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round" />`
        )
      }
      if (dashedPath) {
        parts.push(
          `<path class="series-line series-line-projected" data-series-key="${keyAttr}" data-series-segment="projected" d="${dashedPath}" fill="none" stroke="${stroke}" stroke-width="2.5" stroke-linejoin="round" stroke-dasharray="${SERIES_PROJECTED_DASHARRAY}" />`
        )
      }
      return parts.join('')
    })
    .join('')

  const yTickMarkup = yTickValues
    .map((value) => {
      const y = yScale(value)
      return `
      <line class="grid-line" x1="${leftPad}" y1="${y}" x2="${plotRight}" y2="${y}" stroke="${theme.grid}" stroke-width="1" />
      <text class="y-tick-label" x="${leftPad - 10}" y="${y + 4}" text-anchor="end" fill="${theme.muted}" font-size="11">${escapeHtml(formatY(value))}</text>
    `
    })
    .join('')

  const compactX = width < 520
  const xTickTimes = computeAdaptiveXTicks(minTime, maxTime, plotWidth)
  const xTickMarkup = xTickTimes
    .map((time, index) => {
      const x = xScale(time)
      const isEnd = index === 0 || index === xTickTimes.length - 1
      const anchor = index === 0 ? 'start' : index === xTickTimes.length - 1 ? 'end' : 'middle'
      const label = formatTimestampLabel(time, { compact: compactX && !isEnd })
      return `<text class="x-tick-label" x="${x}" y="${height - 12}" text-anchor="${anchor}" fill="${theme.muted}" font-size="12">${label}</text>`
    })
    .join('')

  const hasZeroCrossing = minTotal < 0 && maxTotal > 0
  const zeroAxisColor = hasZeroCrossing ? theme.zeroWarn : theme.zero
  const zeroAxisMarkup = showZeroAxis
    ? `<line class="zero-axis" x1="${leftPad}" y1="${zeroY}" x2="${plotRight}" y2="${zeroY}" stroke="${zeroAxisColor}" stroke-width="1.5" />`
    : ''
  const areaMarkup =
    showArea && areaPath
      ? `<path class="series-area" d="${areaPath}" fill="${theme.seriesFill}" stroke="none" />`
      : ''
  const showSamplingInSvg =
    options.showSamplingNote !== false &&
    sampledVisible.length < visibleRaw.length &&
    isViewportFull(viewport, domain)
  const samplingNote = showSamplingInSvg
    ? `<text class="chart-sampling-note" x="${plotRight}" y="18" text-anchor="end" fill="${theme.muted}" font-size="11">Showing ${sampledVisible.length.toLocaleString()} of ${visibleRaw.length.toLocaleString()} points</text>`
    : ''

  const ariaRange = `${formatTimestampLabel(minTime)} to ${formatTimestampLabel(maxTime)}`
  const clipId = `chart-plot-clip-${width}x${height}-${primaryKey}`
  container.innerHTML = `
    <svg class="chart-svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="presentation" aria-hidden="true">
      <defs>
        <clipPath id="${clipId}">
          <rect x="${leftPad}" y="${topPad}" width="${plotWidth}" height="${plotHeight}" />
        </clipPath>
      </defs>
      ${
        showTitle
          ? `<text class="chart-title" x="${leftPad}" y="18" fill="${theme.muted}" font-size="12">${escapeHtml(title)}</text>`
          : ''
      }
      ${samplingNote}
      ${yTickMarkup}
      <line x1="${leftPad}" y1="${topPad}" x2="${leftPad}" y2="${plotBottom}" stroke="${theme.axis}" stroke-width="1" />
      <line x1="${leftPad}" y1="${plotBottom}" x2="${plotRight}" y2="${plotBottom}" stroke="${theme.axis}" stroke-width="1" />
      <g data-chart-plot="true" clip-path="url(#${clipId})">
        <rect class="chart-plot-hit" x="${leftPad}" y="${topPad}" width="${plotWidth}" height="${plotHeight}" fill="transparent" />
        ${areaMarkup}
        ${zeroAxisMarkup}
        ${lineMarkup}
        <line class="chart-crosshair-x" x1="${leftPad}" y1="${topPad}" x2="${leftPad}" y2="${plotBottom}" stroke="${theme.crosshair}" stroke-width="1" stroke-dasharray="4 3" visibility="hidden" />
        <line class="chart-crosshair-y" x1="${leftPad}" y1="${topPad}" x2="${plotRight}" y2="${topPad}" stroke="${theme.crosshair}" stroke-width="1" stroke-dasharray="4 3" visibility="hidden" />
        <circle class="chart-crosshair-point" cx="${leftPad}" cy="${topPad}" r="4.5" fill="${theme.series}" stroke="${theme.pointStroke}" stroke-width="2" visibility="hidden" />
      </g>
      ${xTickMarkup}
    </svg>
    <div class="chart-tooltip" hidden></div>
  `
  if (container.setAttribute) {
    container.setAttribute('aria-label', `${ariaLabelPrefix}, visible range ${ariaRange}`)
  }

  const layout = {
    leftPad,
    plotRight,
    topPad,
    plotBottom,
    plotWidth,
    plotHeight,
    width,
    height,
    minTime,
    maxTime,
    yMin,
    yMax,
    valueKey: primaryKey,
    formatY
  }

  if (options.crosshair) {
    updateChartCrosshair(container, options.crosshair, layout)
  }

  return layout
}

export {
  buildConfiguredRows,
  renderConfiguredTable,
  renderConfiguredCards,
  renderConfiguredLists,
  renderActionIcon,
  renderChart,
  readChartThemeColors,
  updateChartCrosshair,
  downsampleSeriesForChart,
  formatAxisAmount,
  formatAxisPercent,
  formatDateLabel,
  formatSignedAmount,
  buildHoldPath,
  buildLinearPath,
  buildHoldAreaPath
}
