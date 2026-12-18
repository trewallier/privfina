import { describe, expect, it } from 'vitest'
import { loadDkjProductSpecYamlFromFiles } from '../src/finance_engine/product_specs/dkj'
import { loadPmapProductSpecYamlFromFiles } from '../src/finance_engine/product_specs/pmap'
import { loadBmapProductSpecYamlFromFiles } from '../src/finance_engine/product_specs/bmap'
import { loadFixmapProductSpecYamlFromFiles } from '../src/finance_engine/product_specs/fixmap'
import { loadMappProductSpecYamlFromFiles } from '../src/finance_engine/product_specs/mapp'
import { loadBabaProductSpecYamlFromFiles } from '../src/finance_engine/product_specs/baba'
import { loadKtvProductSpecYamlFromFiles } from '../src/finance_engine/product_specs/ktv'
import { DKJ_PRODUCT_SPEC } from '../public/controller/dkj-form.js'
import { PMAP_PRODUCT_SPEC } from '../public/controller/pmap-product-spec.js'
import { BMAP_PRODUCT_SPEC } from '../public/controller/bmap-product-spec.js'
import { FIXMAP_PRODUCT_SPEC } from '../public/controller/fixmap-product-spec.js'
import { MAPP_PRODUCT_SPEC } from '../public/controller/mapp-product-spec.js'
import { BABA_PRODUCT_SPEC } from '../public/controller/baba-product-spec.js'
import { KTV_PRODUCT_SPEC } from '../public/controller/ktv-product-spec.js'
import { getCommercialInvestmentFamily } from '../public/controller/commercial-investment-family-registry.js'

const CASES = [
  {
    code: 'dkj',
    load: loadDkjProductSpecYamlFromFiles,
    mirror: DKJ_PRODUCT_SPEC,
    priceModel: 'clean-bid'
  },
  {
    code: 'pmap',
    load: loadPmapProductSpecYamlFromFiles,
    mirror: PMAP_PRODUCT_SPEC,
    priceModel: 'dirty-bid-plus-accrued'
  },
  {
    code: 'bmap',
    load: loadBmapProductSpecYamlFromFiles,
    mirror: BMAP_PRODUCT_SPEC,
    priceModel: 'dirty-bid-plus-accrued'
  },
  {
    code: 'fixmap',
    load: loadFixmapProductSpecYamlFromFiles,
    mirror: FIXMAP_PRODUCT_SPEC,
    priceModel: 'dirty-bid-plus-accrued'
  },
  {
    code: 'mapp',
    load: loadMappProductSpecYamlFromFiles,
    mirror: MAPP_PRODUCT_SPEC,
    priceModel: 'mapp-window-or-dirty-bid'
  },
  {
    code: 'ktv',
    load: loadKtvProductSpecYamlFromFiles,
    mirror: KTV_PRODUCT_SPEC,
    priceModel: 'dirty-bid-plus-accrued'
  },
  {
    code: 'baba',
    load: loadBabaProductSpecYamlFromFiles,
    mirror: BABA_PRODUCT_SPEC,
    priceModel: null
  }
] as const

describe('commercial investment secondaryMarket parity (ADR 0059)', () => {
  for (const entry of CASES) {
    it(`${entry.code}: YAML, mirror, and registry agree`, () => {
      const loaded = entry.load() as any
      expect(loaded.specVersion).toBe('v2alpha4')
      expect(entry.mirror.specVersion).toBe('v2alpha4')
      expect(entry.mirror.secondaryMarket).toEqual(loaded.secondaryMarket)

      const family = getCommercialInvestmentFamily(entry.code)
      expect(family).toBeTruthy()
      if (entry.priceModel == null) {
        expect(loaded.secondaryMarket.transferable).toBe(false)
        expect(family.supportsPrematureSale).toBe(false)
      } else {
        expect(loaded.secondaryMarket.transferable).toBe(true)
        expect(loaded.secondaryMarket.prematureSale.priceModel).toBe(entry.priceModel)
        expect(family.supportsPrematureSale).toBe(true)
        expect(family.earlySalePriceModel).toBe(entry.priceModel)
      }
    })
  }

  it('MÁPP publishes netParWindow', () => {
    const loaded = loadMappProductSpecYamlFromFiles() as any
    expect(loaded.secondaryMarket.netParWindow).toEqual({
      businessDays: 5,
      anchor: 'kamatjuttatas'
    })
    expect(MAPP_PRODUCT_SPEC.secondaryMarket.netParWindow).toEqual({
      businessDays: 5,
      anchor: 'kamatjuttatas'
    })
  })
})
