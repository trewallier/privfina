const PMAP_PRODUCT_SPEC = {
  specVersion: 'v2alpha4',
  id: 'government-security.pmap.standard',
  family: 'government-security',
  variant: 'pmap',
  productCode: 'pmap',
  displayName: 'Premium Hungarian Government Security (PMÁP)',
  denominationUnit: 1,
  secondaryMarket: {
    transferable: true,
    prematureSale: {
      priceModel: 'dirty-bid-plus-accrued',
      settleCalendarId: 'HU-VIBER',
      partialFaceAllowed: true
    }
  },
  inputs: [
    {
      name: 'principal',
      type: 'number',
      label: 'Principal',
      required: true,
      unit: 'currency',
      description: 'Face amount you invest in forints (HUF).',
      constraints: { minimum: 1 }
    },
    {
      name: 'annualCouponRatePct',
      type: 'number',
      label: 'Annual Coupon Rate',
      required: true,
      unit: 'percent',
      description:
        'Yearly interest rate for the current period, as published (already combined; not inflation plus premium).',
      constraints: { minimum: 0, maximum: 100 }
    },
    {
      name: 'purchaseDate',
      type: 'string',
      label: 'Purchase Date',
      required: true,
      unit: 'date',
      description:
        'Date when the purchase is accounted for. Used to compute interest already earned.'
    },
    {
      name: 'issueDate',
      type: 'string',
      label: 'Issue Date',
      required: true,
      unit: 'date',
      description: 'Date this series was issued.'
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
        'First interest payment date when you are not supplying a full coupon schedule.'
    },
    {
      name: 'dayCountConvention',
      type: 'string',
      label: 'Day Count Convention',
      required: false,
      unit: 'text',
      description:
        'How days are counted for accrued interest. Defaults to ACT/360 (fixed year). When ACT/ACT (ÁKK Tényleges/tényleges from offering transcription), accrued follows the Ismertető period-fraction formulas (annual ga over the coupon grid; irregular first period via technical dt0/dt1) — not ISDA calendar-year fraction.',
      constraints: { enum: ['ACT/360', 'ACT/365F', 'ACT/ACT', '30E/360'] }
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
        'Interest already earned from the previous coupon (or issue) through the purchase date.'
    },
    {
      name: 'purchaseAmount',
      type: 'number',
      label: 'Purchase Amount',
      required: false,
      unit: 'currency',
      description: 'Total paid at purchase — principal plus accrued interest when applicable.'
    }
  ],
  ui: {
    formTitle: 'Premium Hungarian Government Security (PMÁP)',
    sections: [
      {
        id: 'pmap-core',
        title: 'PMAP Inputs',
        fieldNames: [
          'principal',
          'purchaseDate',
          'issueDate',
          'maturityDate'
        ]
      }
    ]
  }
}

export { PMAP_PRODUCT_SPEC }
