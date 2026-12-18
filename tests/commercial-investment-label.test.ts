import { describe, expect, it } from 'vitest'
import {
  buildCommercialInvestmentDefaultLabel,
  familyShortNameFromDisplay,
  resolveCommercialFamilyShortName,
  seriesShortNameForLabel,
  shouldAutofillCommercialInvestmentLabel
} from '../public/controller/commercial-investment-label.js'

describe('commercial investment default labels', () => {
  it('extracts family short name from parenthetical display titles', () => {
    expect(familyShortNameFromDisplay('Premium Hungarian Government Security (PMÁP)')).toBe(
      'PMÁP'
    )
    expect(familyShortNameFromDisplay('Hungarian Government Bond (MÁK)')).toBe('MÁK')
    expect(
      familyShortNameFromDisplay('Hungarian Government Security Plus (MÁP Plusz)')
    ).toBe('MÁP Plusz')
    expect(familyShortNameFromDisplay('Discount Treasury Bond (DKJ)')).toBe('DKJ')
  })

  it('builds family + series default labels', () => {
    expect(buildCommercialInvestmentDefaultLabel('PMÁP', '2027/I')).toBe('PMÁP 2027/I')
    expect(buildCommercialInvestmentDefaultLabel('MÁK', '2030/A')).toBe('MÁK 2030/A')
    expect(buildCommercialInvestmentDefaultLabel('MÁP Plusz', '2028/N')).toBe('MÁP Plusz 2028/N')
    expect(buildCommercialInvestmentDefaultLabel('DKJ', '')).toBe('DKJ')
  })

  it('prefers selector short names over ÁKK series ids', () => {
    expect(seriesShortNameForLabel({ id: 'A270422B20', name: '2027/B' })).toBe('2027/B')
    expect(seriesShortNameForLabel('', 'A270422B20')).toBe('')
    expect(seriesShortNameForLabel({ id: 'A270422B20', name: 'A270422B20' })).toBe('')
    expect(seriesShortNameForLabel({ id: 'D270331', name: 'D270331' })).toBe('D270331')
    expect(buildCommercialInvestmentDefaultLabel('MÁK', 'A270422B20')).toBe('MÁK')
  })

  it('resolves short name from product spec mirrors', () => {
    expect(
      resolveCommercialFamilyShortName({
        displayName: 'Bonus Hungarian Government Security (BMÁP)',
        ui: { formTitle: 'Bonus Hungarian Government Security (BMÁP)' }
      })
    ).toBe('BMÁP')
  })

  it('autofills only placeholders or the previous default', () => {
    expect(shouldAutofillCommercialInvestmentLabel('')).toBe(true)
    expect(shouldAutofillCommercialInvestmentLabel('Investment')).toBe(true)
    expect(shouldAutofillCommercialInvestmentLabel('PMÁP 2027/I', 'PMÁP 2027/I')).toBe(true)
    expect(shouldAutofillCommercialInvestmentLabel('My bond', 'PMÁP 2027/I')).toBe(false)
  })
})
