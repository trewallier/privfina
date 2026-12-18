/**
 * Security position card/table chrome for govsec systemKey auto-groups (ADR 0059).
 * Membership stays a listStatus folder; presentation is a single card with leg lines.
 */
import { formatMoneyAmount } from './controller/money-format.js'
import { bindDraggable } from './list-dnd.js'

const LIST_AMOUNT_FRACTION_DIGITS = 0

/**
 * @param {object} folder
 */
export function isSecurityPositionFolder(folder) {
  return Boolean(folder?.systemKey)
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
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

function renderActionIcon(type, included = false) {
  if (type === 'edit') {
    return '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 11.5 3.4 9.1 10.9 1.6a1.5 1.5 0 0 1 2.1 0l1.4 1.4a1.5 1.5 0 0 1 0 2.1L6.9 12.6 4.5 13z" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M9.8 2.7 13.3 6.2" stroke-width="1.4" stroke-linecap="round"/></svg>'
  }
  if (type === 'delete') {
    return '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 4h11" stroke-width="1.4" stroke-linecap="round"/><path d="M6 1.8h4" stroke-width="1.4" stroke-linecap="round"/><path d="M4 4l.7 9.2a1 1 0 0 0 1 .8h4.6a1 1 0 0 0 1-.8L12 4" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M6.5 6.4v5" stroke-width="1.4" stroke-linecap="round"/><path d="M9.5 6.4v5" stroke-width="1.4" stroke-linecap="round"/></svg>'
  }
  if (included) {
    return '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M1.4 8s2.4-4.4 6.6-4.4S14.6 8 14.6 8s-2.4 4.4-6.6 4.4S1.4 8 1.4 8Z" stroke-width="1.4" stroke-linejoin="round"/><circle cx="8" cy="8" r="2" stroke-width="1.4"/></svg>'
  }
  return '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M1.4 8s2.4-4.4 6.6-4.4S14.6 8 14.6 8s-2.4 4.4-6.6 4.4S1.4 8 1.4 8Z" stroke-width="1.4" stroke-linejoin="round"/><circle cx="8" cy="8" r="2" stroke-width="1.4"/><path d="M2.2 13.8 13.8 2.2" stroke-width="1.4" stroke-linecap="round"/></svg>'
}

function summarizePosition(items) {
  let sum = 0
  let faceHuf = 0
  let minDate = null
  let maxDate = null
  for (const row of items || []) {
    sum += Number(row.amount) || 0
    if (!row.isSaleLeg) {
      const rem = Number(row.remainingFaceHuf)
      if (Number.isFinite(rem) && rem >= 0) {
        faceHuf += rem
      }
    }
    const start = String(row.startOrDate || '').trim()
    if (start && start !== '-') {
      if (!minDate || start < minDate) minDate = start
    }
    if (row.isSaleLeg && row.saleSettleDate) {
      const settle = String(row.saleSettleDate)
      if (!maxDate || settle > maxDate) maxDate = settle
    } else {
      const endBit = String(row.endOrCount || '')
      const endMatch = endBit.match(/^(\d{4}-\d{2}-\d{2})/)
      if (endMatch) {
        if (!maxDate || endMatch[1] > maxDate) maxDate = endMatch[1]
      } else if (start && start !== '-') {
        if (!maxDate || start > maxDate) maxDate = start
      }
    }
  }
  const direction = sum < 0 ? 'outflow' : sum > 0 ? 'inflow' : '-'
  const dateSpan =
    minDate && maxDate && minDate !== maxDate
      ? `${minDate} → ${maxDate}`
      : minDate || maxDate || '—'
  return {
    amount: sum,
    faceHuf,
    direction,
    dateSpan,
    legCount: (items || []).length
  }
}

function formatFaceHint(rowData) {
  if (rowData.isSaleLeg) {
    if (rowData.saleFaceHuf == null) return 'face ?'
    return `face ${formatMoneyAmount(rowData.saleFaceHuf, {
      fractionDigits: LIST_AMOUNT_FRACTION_DIGITS
    })}`
  }
  const original =
    rowData.originalFaceHuf != null
      ? formatMoneyAmount(rowData.originalFaceHuf, { fractionDigits: LIST_AMOUNT_FRACTION_DIGITS })
      : null
  const rem = rowData.remainingFaceHuf
  if (rem != null && Number.isFinite(Number(rem))) {
    const remN = Number(rem)
    if (remN <= 0) {
      return original ? `face ${original} · sold` : 'sold'
    }
    if (original && remN < Number(rowData.originalFaceHuf)) {
      return `rem ${formatMoneyAmount(remN, { fractionDigits: LIST_AMOUNT_FRACTION_DIGITS })} of ${original}`
    }
    return `face ${formatMoneyAmount(remN, { fractionDigits: LIST_AMOUNT_FRACTION_DIGITS })}`
  }
  return original ? `face ${original}` : ''
}

/**
 * Compact meta for leg lines (no money amount — amount is a separate nowrap cell).
 */
function formatLegMeta(rowData) {
  if (rowData.isSaleLeg) {
    const settle = rowData.saleSettleDate || rowData.startOrDate || '—'
    return `${settle} · ${formatFaceHint(rowData)}`
  }
  const faceHint = formatFaceHint(rowData)
  const date = rowData.startOrDate || '—'
  return faceHint ? `${date} · ${faceHint}` : date
}

/**
 * Label cell for table/card meta (no signed cash — that lives in the amount column).
 */
function formatLegLine(rowData, { includeKindPrefix = true } = {}) {
  const body = formatLegMeta(rowData)
  if (!includeKindPrefix) return body
  return `${rowData.isSaleLeg ? 'Sell' : 'Buy'} · ${body}`
}

function renderSecurityActionButtons(folder, { forTable = false } = {}) {
  const included = folder.included !== false
  const wrapClass = forTable
    ? 'security-position-actions row-actions'
    : 'security-position-actions folder-edit-row'
  return `
    <div class="${wrapClass}">
      <button
        class="icon-button action-toggle-folder-include ${included ? 'is-active' : ''}"
        type="button"
        aria-label="${included ? 'Exclude security from cumulative summary' : 'Include security in cumulative summary'}"
        title="${included ? 'Exclude security from cumulative summary' : 'Include security in cumulative summary'}"
      >${renderActionIcon('include', included)}</button>
      <button class="icon-button action-edit-security" type="button" aria-label="Edit security" title="Edit first buy or sell">${renderActionIcon('edit')}</button>
      <button class="icon-button danger action-delete-security" type="button" aria-label="Delete security" title="Delete all buy/sell legs">${renderActionIcon('delete')}</button>
    </div>
  `
}

function renderLegLineActions(rowData) {
  return `
    <div class="security-leg-actions row-actions">
      <button
        class="icon-button action-edit"
        data-id="${rowData.id}"
        data-type="${rowData.type}"
        type="button"
        aria-label="Edit transaction"
        title="Edit transaction"
      >${renderActionIcon('edit')}</button>
      <button
        class="icon-button danger action-delete"
        data-id="${rowData.id}"
        data-type="${rowData.type}"
        type="button"
        aria-label="Remove transaction"
        title="Remove transaction"
      >${renderActionIcon('delete')}</button>
    </div>
  `
}

function bindSecurityPositionActions(root, folder, handlers) {
  root.querySelector('.action-toggle-folder-include')?.addEventListener('click', () => {
    handlers.onToggleFolderInclude?.(folder.id, !folder.included)
  })

  root.querySelector('.action-edit-security')?.addEventListener('click', () => {
    handlers.onEditSecurityPosition?.(folder.id)
  })

  root.querySelector('.action-delete-security')?.addEventListener('click', () => {
    handlers.onDeleteSecurityPosition?.(folder.id, folder.name)
  })
}

function bindLegLineActions(root, rowData, handlers) {
  root.querySelector('.action-edit')?.addEventListener('click', () => {
    handlers.onEditInstrument?.(rowData.id)
  })
  root.querySelector('.action-delete')?.addEventListener('click', () => {
    handlers.onDeleteInstrument?.(rowData.id)
  })
}

function appendSecurityLegCard(container, rowData, handlers, folderExcluded) {
  const amountClass =
    rowData.direction === 'outflow' || Number(rowData.amount) < 0 ? 'is-outflow' : 'is-inflow'
  const amount = formatSignedAmount(rowData.amount, rowData.direction, {
    fractionDigits: LIST_AMOUNT_FRACTION_DIGITS
  })
  const line = document.createElement('div')
  line.className = `security-leg-line${folderExcluded ? ' is-folder-excluded' : ''}`
  line.dataset.id = rowData.id
  line.dataset.itemId = rowData.id
  const meta = formatLegMeta(rowData)
  line.innerHTML = `
    <div class="security-leg-copy">
      <span class="security-leg-kind">${rowData.isSaleLeg ? 'Sell' : 'Buy'}</span>
      <span class="security-leg-summary" title="${escapeHtml(meta)}">${escapeHtml(meta)}</span>
    </div>
    <span class="security-leg-amount ${amountClass}">${escapeHtml(amount)}</span>
    ${renderLegLineActions(rowData)}
  `
  bindLegLineActions(line, rowData, handlers)
  container.appendChild(line)
}

/**
 * @param {HTMLElement} container
 * @param {{ folder: object, items: object[] }} folderEntry
 * @param {object} handlers
 * @param {object} dnd
 * @param {number} rootIndex
 */
export function appendSecurityPositionCard(
  container,
  folderEntry,
  handlers,
  dnd,
  rootIndex,
  meta = {}
) {
  const { folder, items } = folderEntry
  const summary = summarizePosition(items)
  const amountClass =
    summary.direction === 'outflow' || summary.amount < 0 ? 'is-outflow' : 'is-inflow'
  const faceLabel = formatMoneyAmount(summary.faceHuf, {
    fractionDigits: LIST_AMOUNT_FRACTION_DIGITS
  })
  const characteristic = formatSignedAmount(summary.amount, summary.direction, {
    fractionDigits: LIST_AMOUNT_FRACTION_DIGITS
  })
  const folderExcluded = Boolean(meta.folderExcluded) || folder.included === false
  const nestedClass = meta.nested ? ' is-nested' : ''

  const block = document.createElement('section')
  block.className = `flow-security-card${nestedClass}${folderExcluded ? ' is-folder-excluded' : ''}`
  block.dataset.systemKey = folder.systemKey || ''
  block.dataset.securityFolderId = folder.id
  // Membership is system-managed. Root securities are root landmarks; nested securities
  // advertise the parent user folder so item drops land in the parent and sibling
  // securities can reorder via insert-before among folderChildOrder.
  if (meta.parentFolderId) {
    block.dataset.dropTarget = 'folder-security'
    block.dataset.folderId = meta.parentFolderId
    block.dataset.parentFolderId = meta.parentFolderId
    block.dataset.dropIndex = String(Number.isInteger(meta.index) ? meta.index : 0)
  } else {
    block.dataset.folderId = folder.id
    block.dataset.dropTarget = 'root'
    block.dataset.dropIndex = String(rootIndex)
  }
  block.dataset.rootIndex = String(rootIndex)
  block.dataset.securityPosition = '1'

  block.innerHTML = `
    <div class="security-position-header folder-header">
      <div class="flow-card-heading">
        <span class="flow-card-type">security</span>
        <h4 class="flow-card-title" title="${escapeHtml(folder.name)}">${escapeHtml(folder.name)}</h4>
      </div>
      <div class="security-position-amounts" title="Remaining face (primary) · net cash (secondary)">
        <p class="flow-card-amount security-face-amount"><span class="security-amount-label">face</span> <span class="security-amount-value">${escapeHtml(
          faceLabel
        )}</span></p>
        <p class="flow-card-amount security-characteristic-amount ${amountClass}"><span class="security-amount-label">net</span> <span class="security-amount-value">${escapeHtml(
          characteristic
        )}</span></p>
      </div>
    </div>
    <div class="security-position-toolbar">
      <p class="flow-card-meta">${escapeHtml(summary.dateSpan)} · ${summary.legCount} transaction${
        summary.legCount === 1 ? '' : 's'
      }</p>
      ${renderSecurityActionButtons(folder)}
    </div>
    <div class="security-leg-list"></div>
  `

  bindSecurityPositionActions(block, folder, handlers)
  const header = block.querySelector('.security-position-header')
  if (dnd?.enabled && header) {
    bindDraggable(header, { kind: 'folder', id: folder.id }, dnd.onDrop, dnd.root)
  }

  const legList = block.querySelector('.security-leg-list')
  for (const rowData of items) {
    appendSecurityLegCard(legList, rowData, handlers, folderExcluded)
  }

  container.appendChild(block)
}

/**
 * @param {HTMLElement} tbody
 * @param {{ folder: object, items: object[] }} folderEntry
 * @param {object} handlers
 * @param {object} dnd
 * @param {number} rootIndex
 */
export function appendSecurityPositionTableRows(
  tbody,
  folderEntry,
  handlers,
  dnd,
  rootIndex,
  meta = {}
) {
  const { folder, items } = folderEntry
  const summary = summarizePosition(items)
  const faceLabel = formatMoneyAmount(summary.faceHuf, {
    fractionDigits: LIST_AMOUNT_FRACTION_DIGITS
  })
  const characteristic = formatSignedAmount(summary.amount, summary.direction, {
    fractionDigits: LIST_AMOUNT_FRACTION_DIGITS
  })
  const folderExcluded = Boolean(meta.folderExcluded) || folder.included === false
  const nestedClass = meta.nested ? ' is-nested' : ''
  const amountClass =
    summary.direction === 'outflow' || summary.amount < 0 ? 'is-outflow' : 'is-inflow'

  const header = document.createElement('tr')
  header.className = `flow-security-row${nestedClass}${folderExcluded ? ' is-folder-excluded' : ''}`
  header.dataset.systemKey = folder.systemKey || ''
  header.dataset.securityFolderId = folder.id
  if (meta.parentFolderId) {
    header.dataset.dropTarget = 'folder-security'
    header.dataset.folderId = meta.parentFolderId
    header.dataset.parentFolderId = meta.parentFolderId
    header.dataset.dropIndex = String(Number.isInteger(meta.index) ? meta.index : 0)
  } else {
    header.dataset.folderId = folder.id
    header.dataset.dropTarget = 'root'
    header.dataset.dropIndex = String(rootIndex)
  }
  header.dataset.rootIndex = String(rootIndex)
  header.dataset.securityPosition = '1'

  header.innerHTML = `
    <td>security</td>
    <td colspan="4">
      <div class="security-position-header folder-header">
        <strong class="folder-name">${escapeHtml(folder.name)}</strong>
        <span class="flow-card-meta">${escapeHtml(summary.dateSpan)} · ${summary.legCount} tx</span>
      </div>
    </td>
    <td>
      <div class="security-position-amounts" title="Remaining face · net cash">
        <span class="security-face-amount"><span class="security-amount-label">face</span> <span class="security-amount-value">${escapeHtml(
          faceLabel
        )}</span></span>
        <span class="security-characteristic-amount ${amountClass}"><span class="security-amount-label">net</span> <span class="security-amount-value">${escapeHtml(
          characteristic
        )}</span></span>
      </div>
    </td>
    <td>investment</td>
    <td class="action-col">${renderSecurityActionButtons(folder, { forTable: true })}</td>
  `

  bindSecurityPositionActions(header, folder, handlers)
  const folderHeader = header.querySelector('.security-position-header')
  if (dnd?.enabled && folderHeader) {
    bindDraggable(folderHeader, { kind: 'folder', id: folder.id }, dnd.onDrop, dnd.root)
  }
  tbody.appendChild(header)

  for (const rowData of items) {
    const row = document.createElement('tr')
    row.className = `flow-item-row is-nested security-leg-row${
      folderExcluded ? ' is-folder-excluded' : ''
    }`
    row.dataset.id = rowData.id
    row.dataset.itemId = rowData.id
    row.innerHTML = `
      <td>${rowData.isSaleLeg ? 'sell' : 'buy'}</td>
      <td colspan="4">${escapeHtml(formatLegLine(rowData))}</td>
      <td>${escapeHtml(
        formatSignedAmount(rowData.amount, rowData.direction, {
          fractionDigits: LIST_AMOUNT_FRACTION_DIGITS
        })
      )}</td>
      <td>${escapeHtml(rowData.category || 'investment')}</td>
      <td class="action-col">${renderLegLineActions(rowData)}</td>
    `
    bindLegLineActions(row, rowData, handlers)
    tbody.appendChild(row)
  }
}
