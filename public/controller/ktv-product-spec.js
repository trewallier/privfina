/** Machine-readable FLOAT reset rules (mirrors product.yaml indexReset / ADR 0047). */
const KTV_INDEX_RESET = Object.freeze({
  tenor: '3M',
  observationBusinessDaysBefore: 3,
  calendarId: 'HU-VIBER',
  roundToPct: 0.01,
  floorPct: 0.01,
  dayCountConvention: 'ACT/360',
  periodMonths: 3
})

const KTV_PRODUCT_SPEC = {
  specVersion: 'v2alpha4',
  id: 'government-security.ktv.standard',
  family: 'government-security',
  variant: 'ktv',
  productCode: 'ktv',
  displayName: 'Hungarian Government Bond (MÁK)',
  denominationUnit: 10000,
  secondaryMarket: {
    transferable: true,
    prematureSale: {
      priceModel: 'dirty-bid-plus-accrued',
      settleCalendarId: 'HU-VIBER',
      partialFaceAllowed: true
    }
  },
  referenceIndex: 'bubor',
  indexReset: KTV_INDEX_RESET,
  inputs: [
    {
      name: 'principal',
      type: 'number',
      label: 'Principal',
      required: true,
      unit: 'currency',
      description:
        'Face amount you invest in forints (HUF). Official ÁKK alapcímlet is 10 000 Ft — principal must be a multiple of 10 000.',
      constraints: { minimum: 10000 }
    },
    {
      name: 'purchasePricePct',
      type: 'number',
      label: 'Clean Price Percent',
      required: true,
      unit: 'percent',
      description:
        'Clean price (nettó árfolyam) as a percent of face (for example 100.93). Dirty purchase cash is clean percent of principal plus accrued interest. Commercial autofill uses published quote ask — sell-side clean price (eladási nettó) — only; never bid, never invent 100 when ask is missing (ADR 0057).',
      constraints: { minimum: 0.01, maximum: 200 }
    },
    {
      name: 'annualCouponRatePct',
      type: 'number',
      label: 'Annual Coupon Rate',
      required: true,
      unit: 'percent',
      description:
        'Published effective annual coupon rate (ga) for FIX, or the FLOAT period rate from published cashflow-derived coupons when present, else indexReset + refs/bubor.json + refs/settlement-calendar.json at calculation / SPA autofill time. Never invent rates; never persist BUBOR-derived FLOAT rates into families/ktv/coupons (official getCashflow rates may — ADR 0049).',
      constraints: { minimum: 0, maximum: 100 }
    },
    {
      name: 'purchaseDate',
      type: 'string',
      label: 'Purchase Date',
      required: true,
      unit: 'date',
      description: 'Date when the purchase is accounted for. Used to compute interest already earned.'
    },
    {
      name: 'issueDate',
      type: 'string',
      label: 'Issue Date',
      required: true,
      unit: 'date',
      description: 'Date this series was issued (kibocsátás napja).'
    },
    {
      name: 'maturityDate',
      type: 'string',
      label: 'Maturity Date',
      required: true,
      unit: 'date',
      description: 'Date the bond repays principal. Taken from the series when autofilled.'
    },
    {
      name: 'firstCouponDate',
      type: 'string',
      label: 'First Coupon Date',
      required: false,
      unit: 'date',
      description:
        'First interest payment date. Prefer ÁKK getCashflow interest rows when present (2027/B — 2020-04-22); else PDF-table offering paymentDates (2037/A — 2026-09-23); else maturity-anniversary every periodMonths. Never use wording-expanded offering calendars (ADR 0050).'
    },
    {
      name: 'dayCountConvention',
      type: 'string',
      label: 'Day Count Convention',
      required: false,
      unit: 'text',
      description:
        'How days are counted for accrued interest and stubs. Locked FIX 2037/A uses ACT/365F. FLOAT indexReset uses ACT/360. ADR 0044 ingest ACT/360 when offering dayCount is null is a quote fallback only — not product math for FIX 2037/A.',
      constraints: { enum: [
  'ACT/360',
  'ACT/365F',
  '30E/360'
] }
    }
  ],
  outputs: [
    {
      name: 'annualCouponRatePct',
      type: 'number',
      label: 'Annual Coupon Rate',
      required: true,
      unit: 'percent',
      description: 'Yearly interest rate applied for the current period.'
    },
    {
      name: 'accruedInterestAmount',
      type: 'number',
      label: 'Accrued Interest',
      required: false,
      unit: 'currency',
      description:
        'Interest already earned from the previous coupon (or issue) through the purchase date. FIX accrues on published ga under ACT/365F; FLOAT accrues under indexReset ACT/360 when the period rate is known.'
    },
    {
      name: 'purchaseAmount',
      type: 'number',
      label: 'Purchase Amount',
      required: false,
      unit: 'currency',
      description:
        'Total paid at purchase — clean price percent of principal plus accrued interest. Matches ISSUE consideration (Ellenérték) and WebKincstár dirty/gross price (bruttó árfolyam = nettó árfolyam + felhalmozott kamat).'
    }
  ],
  ui: {
    formTitle: 'Hungarian Government Bond (MÁK)',
    sections: [
      {
        id: 'ktv-core',
        title: 'MÁK Inputs',
        fieldNames: [
          'principal',
          'purchasePricePct',
          'purchaseDate',
          'issueDate',
          'maturityDate'
        ]
      }
    ]
  }
}

export { KTV_PRODUCT_SPEC, KTV_INDEX_RESET }
