/**
 * Shared coupon-period table for coupon-bearing commercial hosts (ADR 0040).
 * UI: From | Rate % only. Derives schedule `to`, syncs firstCouponDate + annualCouponRatePct.
 * Fix-rate schedules propagate Rate edits to every row; stepped schedules edit independently.
 * Reset-linked families (PMÁP/BMÁP) never enter fixed-propagate mode.
 */

import { getCommercialInvestmentFamily } from './commercial-investment-family-registry.js'

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const editorsByPrefix = new Map()

/** @typedef {'fixed'|'stepped'|'reset'} CouponRateSemantics */

function resolveCouponRateSemantics(prefix, override) {
  if (override === 'fixed' || override === 'stepped' || override === 'reset') {
    return override
  }
  const entry = getCommercialInvestmentFamily(prefix)
  const fromRegistry = entry?.couponRateSemantics
  if (fromRegistry === 'fixed' || fromRegistry === 'stepped' || fromRegistry === 'reset') {
    return fromRegistry
  }
  return 'fixed'
}

/** Same trash path as render.js `renderActionIcon('delete')` — kept local to avoid coupling. */
const REMOVE_PERIOD_ICON_SVG =
  '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 4h11" stroke-width="1.4" stroke-linecap="round"/><path d="M6 1.8h4" stroke-width="1.4" stroke-linecap="round"/><path d="M4 4l.7 9.2a1 1 0 0 0 1 .8h4.6a1 1 0 0 0 1-.8L12 4" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M6.5 6.4v5" stroke-width="1.4" stroke-linecap="round"/><path d="M9.5 6.4v5" stroke-width="1.4" stroke-linecap="round"/></svg>'

const ADD_PERIOD_ICON_SVG =
  '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 3v10" stroke-width="1.4" stroke-linecap="round"/><path d="M3 8h10" stroke-width="1.4" stroke-linecap="round"/></svg>'

function isValidIsoDate(value) {
  return ISO_DATE_RE.test(String(value || '').trim())
}

function parseDefinedRate(raw) {
  if (raw == null || raw === '') return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

/**
 * True when ≤1 distinct defined rate (flat / single-row / empty → fix mode).
 * Reset-linked semantics never use fixed propagate mode.
 * @param {Array<{ rate?: number|null }>} rows
 * @param {CouponRateSemantics} [semantics='fixed']
 */
function isFixedCouponSchedule(rows, semantics = 'fixed') {
  if (semantics === 'reset') return false
  const rates = (Array.isArray(rows) ? rows : [])
    .map((row) => parseDefinedRate(row?.rate))
    .filter((rate) => rate != null)
  if (rates.length <= 1) return true
  const first = rates[0]
  return rates.every((rate) => rate === first)
}

function clampCouponRatePct(raw) {
  if (raw == null || raw === '') return ''
  const n = Number(raw)
  if (!Number.isFinite(n)) return ''
  const clamped = Math.min(100, Math.max(0, n))
  const rounded = Math.round(clamped * 100) / 100
  return String(rounded)
}

function addCalendarDaysIso(iso, deltaDays) {
  const text = String(iso || '').trim()
  if (!isValidIsoDate(text)) return null
  const [y, m, d] = text.split('-').map(Number)
  const utc = new Date(Date.UTC(y, m - 1, d))
  utc.setUTCDate(utc.getUTCDate() + deltaDays)
  const yy = utc.getUTCFullYear()
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(utc.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

/**
 * Sort by from. Preserve an explicit `to` when present; otherwise derive
 * day-before-next-From (last band stays null).
 * @param {Array<{ from?: string, to?: string|null, rate?: number|null }>} rows
 */
function deriveCouponScheduleTos(rows) {
  const cleaned = (Array.isArray(rows) ? rows : [])
    .map((row) => {
      const from = String(row?.from || '').trim()
      const rawTo = row?.to
      const to =
        rawTo == null || rawTo === ''
          ? null
          : isValidIsoDate(String(rawTo).trim())
            ? String(rawTo).trim()
            : null
      return {
        from: isValidIsoDate(from) ? from : '',
        to,
        rate: parseDefinedRate(row?.rate),
        preserveTo: to != null
      }
    })
    .filter((row) => row.from || row.rate != null)

  const withFrom = cleaned.filter((row) => isValidIsoDate(row.from))
  const withoutFrom = cleaned.filter((row) => !isValidIsoDate(row.from))
  withFrom.sort((a, b) => a.from.localeCompare(b.from))
  const ordered = [...withFrom, ...withoutFrom]

  return ordered.map((row, index) => {
    const next = ordered[index + 1]
    let to = row.preserveTo ? row.to : null
    if (
      to == null &&
      isValidIsoDate(row.from) &&
      next &&
      isValidIsoDate(next.from)
    ) {
      to = addCalendarDaysIso(next.from, -1)
    }
    return {
      from: row.from || undefined,
      to,
      rate: row.rate
    }
  })
}

/**
 * Map schedule band starts to engine firstCouponDate (first payment).
 * - ≥2 sorted Froms → second From (typically first payment / start of period 2)
 * - 1 band with `to` → day after `to`
 * - 1 open-ended band → keep existing autofill/payment date when it is after the band start
 */
function resolveFirstCouponDateFromSchedule(derived, existingFirstCoupon) {
  const rows = Array.isArray(derived) ? derived : []
  const froms = rows
    .map((row) => String(row?.from || '').trim())
    .filter((from) => isValidIsoDate(from))
  const existing = String(existingFirstCoupon || '').trim()

  if (froms.length >= 2) {
    return froms[1]
  }
  if (froms.length === 1) {
    const band = rows.find((row) => String(row?.from || '').trim() === froms[0])
    const to = String(band?.to || '').trim()
    if (isValidIsoDate(to)) {
      return addCalendarDaysIso(to, 1) || ''
    }
    if (isValidIsoDate(existing) && existing > froms[0]) {
      return existing
    }
    return isValidIsoDate(existing) ? existing : ''
  }
  return isValidIsoDate(existing) ? existing : ''
}

function periodRowLabel(index) {
  if (index === 0) return 'Issue / period start'
  if (index === 1) return 'First coupon'
  return `Period ${index + 1}`
}

function resolveAnnualCouponRatePctFromRows(rows, purchaseIso) {
  const list = Array.isArray(rows) ? rows : []
  const day = String(purchaseIso || '').trim()
  if (isValidIsoDate(day)) {
    const covering = list.find((row) => {
      const from = String(row?.from || '').trim()
      if (!isValidIsoDate(from) || from > day) return false
      const to = row?.to
      if (to != null && to !== '' && String(to) < day) return false
      return parseDefinedRate(row?.rate) != null
    })
    if (covering) return parseDefinedRate(covering.rate)
    const prior = list
      .filter(
        (row) =>
          isValidIsoDate(String(row?.from || '')) &&
          String(row.from) <= day &&
          parseDefinedRate(row?.rate) != null
      )
      .sort((a, b) => String(b.from).localeCompare(String(a.from)))[0]
    if (prior) return parseDefinedRate(prior.rate)
  }
  for (const row of list) {
    const rate = parseDefinedRate(row?.rate)
    if (rate != null) return rate
  }
  return null
}

function normalizeUiRows(rows) {
  const list = Array.isArray(rows) ? rows : []
  const mapped = list.map((row) => {
    const rawTo = row?.to
    const to =
      rawTo == null || rawTo === ''
        ? null
        : isValidIsoDate(String(rawTo).trim())
          ? String(rawTo).trim()
          : null
    return {
      from: String(row?.from || '').trim(),
      to,
      rate: parseDefinedRate(row?.rate)
    }
  })
  if (mapped.length === 0) {
    return [{ from: '', to: null, rate: null }]
  }
  return mapped
}

function sortUiRowsByFrom(rows) {
  return [...rows].sort((a, b) => {
    const aOk = isValidIsoDate(a.from)
    const bOk = isValidIsoDate(b.from)
    if (aOk && bOk) return a.from.localeCompare(b.from)
    if (aOk) return -1
    if (bOk) return 1
    return 0
  })
}

function readHiddenSchedule(form, prefix) {
  const input = form?.querySelector(`#${prefix}-coupon-schedule`)
  const text = String(input?.value || '').trim()
  if (!text) return []
  try {
    const parsed = JSON.parse(text)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/** Ignore issue-only blank starters so firstCouponDate seeding can still run. */
function isMeaningfulCouponSchedule(schedule) {
  if (!Array.isArray(schedule) || schedule.length === 0) return false
  if (schedule.some((row) => parseDefinedRate(row?.rate) != null)) return true
  const froms = schedule
    .map((row) => String(row?.from || '').trim())
    .filter((from) => isValidIsoDate(from))
  return froms.length >= 2
}

/** Keep engine sync inputs as non-validating hidden FormData carriers. */
function normalizeCouponEngineSyncFields(form, prefix) {
  if (!form || !prefix) return
  for (const id of [`${prefix}-annual-coupon-rate-pct`, `${prefix}-first-coupon-date`]) {
    const input = form.querySelector(`#${id}`)
    if (!input) continue
    input.type = 'hidden'
    input.required = false
    input.removeAttribute('min')
    input.removeAttribute('max')
    input.removeAttribute('step')
  }
}

function createEditor(prefix, rootEl, form, options = {}) {
  let rateSemantics = resolveCouponRateSemantics(prefix, options.rateSemantics)
  let fixedMode = rateSemantics !== 'reset'
  let marketLocked = false
  let hostActive = true
  let rows = [{ from: '', rate: null }]
  let hintEl = null
  let bodyEl = null
  let syncing = false

  function getPurchaseDate() {
    return String(form?.querySelector(`#${prefix}-purchase-date`)?.value || '').trim()
  }

  function getIssueDate() {
    return String(form?.querySelector(`#${prefix}-issue-date`)?.value || '').trim()
  }

  function controlsInteractive() {
    return hostActive && !marketLocked
  }

  function syncHiddenFields() {
    if (!form || syncing) return
    syncing = true
    try {
      normalizeCouponEngineSyncFields(form, prefix)
      const derived = deriveCouponScheduleTos(rows)
      const scheduleInput = form.querySelector(`#${prefix}-coupon-schedule`)
      if (scheduleInput) {
        const persistable = derived.filter(
          (row) => isValidIsoDate(row.from) || row.rate != null
        )
        scheduleInput.value = isMeaningfulCouponSchedule(persistable)
          ? JSON.stringify(
              persistable.map((row) => ({
                from: row.from,
                to: row.to ?? null,
                rate: row.rate
              }))
            )
          : ''
      }

      const firstCouponInput = form.querySelector(`#${prefix}-first-coupon-date`)
      if (firstCouponInput) {
        firstCouponInput.value = resolveFirstCouponDateFromSchedule(
          derived,
          firstCouponInput.value
        )
      }

      const annual = resolveAnnualCouponRatePctFromRows(derived, getPurchaseDate())
      const annualInput = form.querySelector(`#${prefix}-annual-coupon-rate-pct`)
      if (annualInput) {
        annualInput.value = annual == null ? '' : String(annual)
      }
    } finally {
      syncing = false
    }
  }

  function updateHint() {
    if (!hintEl) return
    if (rateSemantics === 'reset') {
      hintEl.textContent =
        'Variable coupon: empty Rate % until the period is published.'
      return
    }
    hintEl.textContent = fixedMode
      ? 'Fixed coupon: rate edits apply to all periods.'
      : 'Stepped coupon: each period has its own rate.'
  }

  function setRowRate(index, raw, { propagate = true } = {}) {
    const clamped = clampCouponRatePct(raw)
    const rate = clamped === '' ? null : Number(clamped)
    if (propagate && fixedMode) {
      rows = rows.map((row) => ({ ...row, rate }))
    } else if (rows[index]) {
      rows[index] = { ...rows[index], rate }
    }
  }

  function onRateInput(index, value) {
    if (!controlsInteractive()) return
    setRowRate(index, value, { propagate: fixedMode })
    render()
    syncHiddenFields()
    form?.dispatchEvent(new Event('input', { bubbles: true }))
  }

  function onFromInput(index, value) {
    if (!controlsInteractive()) return
    if (!rows[index]) return
    // Clear preserved `to` when From changes; re-sort so captions match sync order.
    rows[index] = { ...rows[index], from: String(value || '').trim(), to: null }
    rows = sortUiRowsByFrom(rows)
    render()
    syncHiddenFields()
    form?.dispatchEvent(new Event('input', { bubbles: true }))
  }

  function addRow() {
    if (!controlsInteractive()) return
    const sharedRate = fixedMode
      ? rows.map((row) => row.rate).find((rate) => rate != null) ?? null
      : null
    rows = [...rows, { from: '', rate: sharedRate }]
    render()
    syncHiddenFields()
  }

  function removeRow(index) {
    if (!controlsInteractive()) return
    if (rows.length <= 1) {
      rows = [{ from: '', rate: null }]
    } else {
      rows = rows.filter((_, i) => i !== index)
    }
    fixedMode = isFixedCouponSchedule(rows, rateSemantics)
    render()
    syncHiddenFields()
  }

  /** Single markup: header + period rows; always one From | Rate % | remove row. */
  function render() {
    if (!bodyEl) return
    bodyEl.replaceChildren()

    const header = document.createElement('div')
    header.className = 'coupon-schedule-header'
    header.setAttribute('aria-hidden', 'true')
    header.innerHTML =
      '<span>From</span><span>Rate %</span><span class="coupon-schedule-actions-col"></span>'

    const list = document.createElement('div')
    list.className = 'coupon-schedule-rows'
    list.setAttribute('role', 'table')
    list.setAttribute('aria-label', 'Coupon periods')

    rows.forEach((row, index) => {
      const rowLabel = periodRowLabel(index)
      const group = document.createElement('div')
      group.className = 'coupon-schedule-period'
      group.setAttribute('role', 'row')
      group.setAttribute('aria-label', rowLabel)

      const caption = document.createElement('div')
      caption.className = 'coupon-schedule-period-caption'
      caption.textContent = rowLabel

      const fromLabel = document.createElement('label')
      fromLabel.className = 'coupon-schedule-from-wrap'
      const fromTitle = document.createElement('span')
      fromTitle.className = 'coupon-schedule-field-label'
      fromTitle.textContent = 'From'
      const fromInput = document.createElement('input')
      fromInput.type = 'date'
      fromInput.value = row.from || ''
      fromInput.className = 'coupon-schedule-from'
      fromInput.setAttribute('aria-label', `${rowLabel} from`)
      fromInput.disabled = !controlsInteractive()
      fromInput.addEventListener('change', () => onFromInput(index, fromInput.value))
      fromLabel.append(fromTitle, fromInput)

      const rateLabel = document.createElement('label')
      rateLabel.className = 'coupon-schedule-rate-wrap'
      const rateTitle = document.createElement('span')
      rateTitle.className = 'coupon-schedule-field-label'
      rateTitle.textContent = 'Rate %'
      const rateInput = document.createElement('input')
      rateInput.type = 'number'
      rateInput.min = '0'
      rateInput.max = '100'
      // step=any avoids flaky native (value-min)%step checks; clamp still enforces 0.01.
      rateInput.step = 'any'
      rateInput.value = row.rate == null ? '' : String(row.rate)
      rateInput.className = 'coupon-schedule-rate'
      rateInput.setAttribute('aria-label', `Period ${index + 1} annual coupon rate percent`)
      rateInput.disabled = !controlsInteractive()
      // Only the active host's first rate participates in native constraint validation.
      rateInput.required = hostActive && index === 0
      rateInput.addEventListener('change', () => {
        const clamped = clampCouponRatePct(rateInput.value)
        rateInput.value = clamped
        onRateInput(index, clamped)
      })
      rateInput.addEventListener('blur', () => {
        const clamped = clampCouponRatePct(rateInput.value)
        if (rateInput.value !== clamped) {
          rateInput.value = clamped
          onRateInput(index, clamped)
        }
      })
      rateLabel.append(rateTitle, rateInput)

      const removeBtn = document.createElement('button')
      removeBtn.type = 'button'
      removeBtn.className = 'coupon-schedule-remove icon-button danger'
      removeBtn.innerHTML = REMOVE_PERIOD_ICON_SVG
      const removeLabel = `Remove period ${index + 1}`
      removeBtn.setAttribute('aria-label', removeLabel)
      removeBtn.title = removeLabel
      removeBtn.disabled = !controlsInteractive()
      removeBtn.addEventListener('click', () => removeRow(index))

      group.append(caption, fromLabel, rateLabel, removeBtn)
      list.appendChild(group)
    })

    bodyEl.append(header, list)
    updateHint()

    const addBtn = rootEl.querySelector('.coupon-schedule-add')
    if (addBtn) addBtn.disabled = !controlsInteractive()
  }

  function setSchedule(scheduleRows, { reevaluateMode = true } = {}) {
    rows = sortUiRowsByFrom(normalizeUiRows(scheduleRows))
    if (reevaluateMode) {
      fixedMode = isFixedCouponSchedule(rows, rateSemantics)
    }
    if (rows.length === 1 && !rows[0].from && isValidIsoDate(getIssueDate())) {
      rows[0] = { ...rows[0], from: getIssueDate() }
    }
    render()
    syncHiddenFields()
  }

  function setRateSemantics(semantics) {
    rateSemantics = resolveCouponRateSemantics(prefix, semantics)
    fixedMode = isFixedCouponSchedule(rows, rateSemantics)
    updateHint()
    render()
  }

  function setMarketLocked(locked) {
    marketLocked = Boolean(locked)
    render()
  }

  function setHostActive(active) {
    hostActive = Boolean(active)
    render()
    if (!hostActive) {
      // Ensure inactive editors never block form checkValidity().
      rootEl.querySelectorAll('input').forEach((input) => {
        input.required = false
        input.disabled = true
      })
    }
  }

  function loadFromHidden() {
    normalizeCouponEngineSyncFields(form, prefix)
    const schedule = readHiddenSchedule(form, prefix)
    const annualInput = form?.querySelector(`#${prefix}-annual-coupon-rate-pct`)
    const firstCouponInput = form?.querySelector(`#${prefix}-first-coupon-date`)
    const annual = parseDefinedRate(annualInput?.value)
    const firstCoupon = String(firstCouponInput?.value || '').trim()
    const issue = getIssueDate()

    if (isMeaningfulCouponSchedule(schedule)) {
      // Prefer published/saved schedule as-is (row1 often issue, row2 often first payment).
      setSchedule(schedule, { reevaluateMode: true })
    } else if (isValidIsoDate(firstCoupon) && isValidIsoDate(issue) && firstCoupon > issue) {
      setSchedule(
        [
          { from: issue, rate: annual },
          { from: firstCoupon, rate: annual }
        ],
        { reevaluateMode: true }
      )
    } else if (isValidIsoDate(firstCoupon) || annual != null) {
      setSchedule(
        [{ from: isValidIsoDate(issue) ? issue : firstCoupon, rate: annual }],
        { reevaluateMode: true }
      )
      // Preserve autofill payment date when we only seeded a single issue band.
      if (firstCouponInput && isValidIsoDate(firstCoupon)) {
        firstCouponInput.value = firstCoupon
      }
    } else {
      setSchedule([], { reevaluateMode: true })
    }

    const annualSourced = annualInput?.dataset?.marketSourced === 'true'
    const scheduleSourced =
      form?.querySelector(`#${prefix}-coupon-schedule`)?.dataset?.marketSourced === 'true'
    setMarketLocked(annualSourced || scheduleSourced)
  }

  rootEl.replaceChildren()
  rootEl.classList.add('coupon-schedule-editor')
  rootEl.dataset.prefix = prefix

  const title = document.createElement('div')
  title.className = 'coupon-schedule-title label-title'
  title.textContent = 'Coupon periods'

  hintEl = document.createElement('p')
  hintEl.className = 'coupon-schedule-hint'
  hintEl.setAttribute('aria-live', 'polite')

  bodyEl = document.createElement('div')
  bodyEl.className = 'coupon-schedule-body'

  const addBtn = document.createElement('button')
  addBtn.type = 'button'
  addBtn.className = 'coupon-schedule-add'
  addBtn.innerHTML = `${ADD_PERIOD_ICON_SVG}<span>Add period</span>`
  addBtn.addEventListener('click', addRow)

  rootEl.append(title, hintEl, bodyEl, addBtn)

  const api = {
    prefix,
    setSchedule,
    setRateSemantics,
    loadFromHidden,
    setMarketLocked,
    setHostActive,
    syncHiddenFields,
    getRows: () => rows.map((row) => ({ from: row.from, rate: row.rate, to: row.to ?? null })),
    isFixedMode: () => fixedMode,
    getRateSemantics: () => rateSemantics,
    isHostActive: () => hostActive
  }
  editorsByPrefix.set(prefix, api)
  loadFromHidden()
  return api
}

function mountCouponScheduleEditor(prefix, rootEl, form, options = {}) {
  if (!rootEl || !form) return null
  const existing = editorsByPrefix.get(prefix)
  if (existing && rootEl.dataset.mounted === 'true') {
    if (options.rateSemantics) {
      existing.setRateSemantics?.(options.rateSemantics)
    }
    return existing
  }
  rootEl.dataset.mounted = 'true'
  return createEditor(prefix, rootEl, form, options)
}

function refreshCouponScheduleEditor(prefix, form, options = {}) {
  const root = form?.querySelector(`#${prefix}-coupon-schedule-editor`)
  if (!root) return null
  return mountCouponScheduleEditor(prefix, root, form, options)
}

function ensureAllCouponScheduleEditors(form) {
  if (!form) return
  form.querySelectorAll('[id$="-coupon-schedule-editor"]').forEach((root) => {
    const prefix = String(root.id || '').replace(/-coupon-schedule-editor$/, '')
    if (!prefix) return
    normalizeCouponEngineSyncFields(form, prefix)
    const semantics = getCommercialInvestmentFamily(prefix)?.couponRateSemantics
    const editor = mountCouponScheduleEditor(prefix, root, form, {
      rateSemantics: semantics
    })
    editor?.syncHiddenFields?.()
  })
}

/**
 * Enable interactive validation only on the selected coupon-bearing family.
 * Inactive editors disable controls and clear `required` so they cannot block submit.
 * Also disable inactive hosts' engine-sync hiddens (shared FormData names).
 */
function setActiveCouponScheduleEditor(form, activePrefix) {
  if (!form) return
  ensureAllCouponScheduleEditors(form)
  form.querySelectorAll('[id$="-coupon-schedule-editor"]').forEach((root) => {
    const prefix = String(root.id || '').replace(/-coupon-schedule-editor$/, '')
    const editor = editorsByPrefix.get(prefix)
    if (!editor) return
    const active = Boolean(activePrefix) && prefix === activePrefix
    editor.setHostActive(active)
    const wrap = root.closest(`[id="investment-${prefix}-wrap"]`) || root.parentElement
    wrap?.querySelectorAll?.('.coupon-engine-sync input[name]').forEach((input) => {
      input.disabled = !active
    })
  })
}

function syncCouponScheduleEditorAfterMarket(prefix, form) {
  normalizeCouponEngineSyncFields(form, prefix)
  const editor = refreshCouponScheduleEditor(prefix, form)
  if (!editor) return
  editor.loadFromHidden()
}

/** Recompute hidden annualCouponRatePct / firstCouponDate / schedule without reloading rows. */
function resyncCouponScheduleEngineFields(prefix, form) {
  normalizeCouponEngineSyncFields(form, prefix)
  const editor = editorsByPrefix.get(prefix) || refreshCouponScheduleEditor(prefix, form)
  editor?.syncHiddenFields?.()
}

/** Test-only: drop mounted editor instances between cases. */
function resetCouponScheduleEditorsForTests() {
  editorsByPrefix.clear()
}

export {
  isFixedCouponSchedule,
  clampCouponRatePct,
  deriveCouponScheduleTos,
  resolveFirstCouponDateFromSchedule,
  periodRowLabel,
  resolveAnnualCouponRatePctFromRows,
  normalizeCouponEngineSyncFields,
  mountCouponScheduleEditor,
  refreshCouponScheduleEditor,
  ensureAllCouponScheduleEditors,
  setActiveCouponScheduleEditor,
  syncCouponScheduleEditorAfterMarket,
  resyncCouponScheduleEngineFields,
  resetCouponScheduleEditorsForTests
}
