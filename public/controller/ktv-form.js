import { KTV_PRODUCT_SPEC } from './ktv-product-spec.js'
import {
  mapKtvSpecInputsToLegacyInvestmentInput,
  generateKtvInstrumentBundleFromSpecInputs
} from './ktv-calculation-adapter.js'
import {
  toInputType,
  applyNumericConstraints,
  orderedSpecFields
} from './spec-form-utils.js'
import { applyFieldChrome, ensureFieldLabelTitleElement } from './field-chrome.js'
import { applyDenominationToMoneyInput, parseMoneyAmount } from './money-format.js'
import { parseCouponScheduleField } from './commercial-investment-coupon-profile.js'

const KTV_FRONTEND_FIELD_ADAPTER = {
  principal: { inputId: 'ktv-principal', formName: 'principal' },
  purchasePricePct: {
    inputId: 'ktv-purchase-price-pct',
    formName: 'purchasePricePct'
  },
  annualCouponRatePct: {
    inputId: 'ktv-annual-coupon-rate-pct',
    formName: 'annualCouponRatePct'
  },
  maturityDate: { inputId: 'ktv-maturity-date', formName: 'maturityDate' },
  purchaseDate: { inputId: 'ktv-purchase-date', formName: 'purchaseDate' },
  issueDate: { inputId: 'ktv-issue-date', formName: 'issueDate' },
  firstCouponDate: { inputId: 'ktv-first-coupon-date', formName: 'firstCouponDate' }
}

const KTV_OUTPUT_PREVIEW_ADAPTER = {
  purchaseAmount: {
    inputId: 'commercial-investment-purchase-preview',
    legacyInputId: 'investment-purchase-preview'
  },
  annualCouponRatePct: {
    inputId: 'commercial-investment-inflation-schedule-preview',
    legacyInputId: 'investment-inflation-schedule-preview'
  }
}

function queryFormInput(form, adapter) {
  if (!form || !adapter) return null
  return (
    form.querySelector(`#${adapter.inputId}`) ||
    (adapter.legacyInputId ? form.querySelector(`#${adapter.legacyInputId}`) : null)
  )
}

function applyKtvSpecToForm({
  investmentForm,
  investmentBox,
  setAmountDefaultIfEmpty = false
} = {}) {
  void investmentBox
  if (!investmentForm) return

  const fields = orderedSpecFields(KTV_PRODUCT_SPEC)

  fields.forEach((field) => {
    const adapter = KTV_FRONTEND_FIELD_ADAPTER[field.name]
    if (!adapter) return
    const input = investmentForm.querySelector(`#${adapter.inputId}`)
    if (!input) return

    input.name = adapter.formName
    if (field.unit === 'currency' || input.classList.contains('money-amount')) {
      input.type = 'text'
      input.setAttribute('inputmode', 'decimal')
      input.classList.add('money-amount')
      if (field.name === 'principal') {
        // Only seed defaults on create paths; edit populate must run after this apply.
        applyDenominationToMoneyInput(input, {
          denominationUnit: KTV_PRODUCT_SPEC.denominationUnit,
          minimum: field.constraints?.minimum,
          setDefaultIfEmpty: setAmountDefaultIfEmpty
        })
      }
    } else {
      input.type = toInputType(field)
    }
    if (input.type === 'number') {
      applyNumericConstraints(input, field.constraints)
      if (field.type === 'integer') input.step = '1'
    }

    const label = input.closest('label')
    if (label) {
      applyFieldChrome(
        label,
        {
          label: field.label,
          description: field.description || '',
          required: Boolean(field.required),
          role: 'input',
          helpId: `${adapter.inputId}-help`,
          labelClassName: 'ktv-field-label'
        },
        input
      )
    }
  })

  KTV_PRODUCT_SPEC.outputs.forEach((field) => {
    const adapter = KTV_OUTPUT_PREVIEW_ADAPTER[field.name]
    if (!adapter) return
    const input = queryFormInput(investmentForm, adapter)
    const label = input ? input.closest('label') : null
    if (!label) return
    applyFieldChrome(
      label,
      {
        label: field.label,
        description: field.description || '',
        required: false,
        role: 'output',
        helpId: `${input.id}-help`,
        labelClassName: 'investment-field-label'
      },
      input
    )
  })
}

function setKtvFieldVisibility(investmentForm, visible) {
  // Main host wrap is toggled by the family registry hostWrapId (ADR 0040).
  void investmentForm
  void visible
}

function parseAkkCashflowInterestField(raw) {
  const text = String(raw || '').trim()
  if (!text) return undefined
  try {
    const parsed = JSON.parse(text)
    return parsed != null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed
      : undefined
  } catch {
    return undefined
  }
}

function mapFormDataToKtvSpecInputs(formData) {
  const periodMonthsRaw = String(formData.get('periodMonths') || '').trim()
  const periodMonths = periodMonthsRaw ? Number(periodMonthsRaw) : undefined
  const faceRaw = String(formData.get('face') || '').trim()
  const face = faceRaw ? Number(faceRaw) : undefined
  return {
    principal: parseMoneyAmount(formData.get('principal')),
    purchasePricePct: parseMoneyAmount(formData.get('purchasePricePct')),
    annualCouponRatePct: Number(formData.get('annualCouponRatePct')),
    purchaseDate: String(formData.get('purchaseDate') || '').trim(),
    issueDate: String(formData.get('issueDate') || '').trim(),
    maturityDate: String(formData.get('maturityDate') || '').trim(),
    firstCouponDate: String(formData.get('firstCouponDate') || '').trim() || undefined,
    dayCountConvention: String(formData.get('dayCountConvention') || '').trim() || undefined,
    couponSchedule: parseCouponScheduleField(formData.get('couponSchedule')),
    periodMonths:
      periodMonths != null && Number.isFinite(periodMonths) && periodMonths > 0
        ? periodMonths
        : undefined,
    face: face != null && Number.isFinite(face) && face > 0 ? face : undefined,
    akkCashflowInterestByPaymentIso: parseAkkCashflowInterestField(
      formData.get('akkCashflowInterestByPaymentIso')
    )
  }
}

function mapKtvSpecInputsToInvestmentBundleInput(specInputs, meta = {}) {
  const legacyInput = mapKtvSpecInputsToLegacyInvestmentInput(specInputs)

  return {
    id: meta.id,
    productId: KTV_PRODUCT_SPEC.id,
    productSpecVersion: KTV_PRODUCT_SPEC.specVersion,
    label: meta.label || KTV_PRODUCT_SPEC.ui.formTitle,
    subtype: 'ktv',
    purchaseDate: legacyInput.transactionDate,
    maturityDate: legacyInput.dueDate,
    issueDate: legacyInput.issueDate,
    transactionDate: legacyInput.transactionDate,
    dueDate: legacyInput.dueDate,
    principal: legacyInput.principal,
    purchasePricePct: specInputs.purchasePricePct,
    purchasePrice: undefined,
    annualRate: undefined,
    spreadRate: undefined,
    yearlyInflationRaw: '',
    saleDate: '',
    saleValue: undefined,
    couponPeriod: specInputs.firstCouponDate || '',
    category: meta.category || 'investment',
    description: meta.description,
    createdAt: meta.createdAt,
    annualCouponRatePct: specInputs.annualCouponRatePct,
    firstCouponDate: specInputs.firstCouponDate,
    dayCountConvention: specInputs.dayCountConvention,
    couponSchedule: specInputs.couponSchedule,
    periodMonths: specInputs.periodMonths,
    face: specInputs.face,
    akkCashflowInterestByPaymentIso: specInputs.akkCashflowInterestByPaymentIso
  }
}

export {
  KTV_PRODUCT_SPEC,
  KTV_FRONTEND_FIELD_ADAPTER,
  KTV_OUTPUT_PREVIEW_ADAPTER,
  applyKtvSpecToForm,
  setKtvFieldVisibility,
  mapFormDataToKtvSpecInputs,
  mapKtvSpecInputsToInvestmentBundleInput,
  generateKtvInstrumentBundleFromSpecInputs,
  orderedSpecFields,
  ensureFieldLabelTitleElement
}
