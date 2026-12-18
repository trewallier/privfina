import { describe, expect, it } from 'vitest'
import { emptyListStatus } from '../public/list-status.js'
import {
  countBuyLegsForPosition,
  pickPrimarySecurityLegId,
  reconcileGovsecOfferingFolders
} from '../public/controller/commercial-investment-offering-folders.js'

describe('govsec offering auto-folders (ADR 0059)', () => {
  it('groups buy and sell legs of the same offering under a systemKey folder', () => {
    const bundles = [
      {
        id: 'buy-1',
        instrumentType: 'investment',
        label: 'PMÁP 2027/I',
        config: {
          marketFamily: 'pmap',
          marketSeriesId: 'A270324I22',
          marketSeriesName: '2027/I',
          principal: 100_000,
          purchaseDate: '2026-01-15'
        }
      },
      {
        id: 'buy-2',
        instrumentType: 'investment',
        label: 'PMÁP 2027/I B',
        config: {
          marketFamily: 'pmap',
          marketSeriesId: 'A270324I22',
          marketSeriesName: '2027/I',
          principal: 50_000,
          purchaseDate: '2026-06-01'
        }
      },
      {
        id: 'sell-1',
        instrumentType: 'investment',
        label: 'PMÁP 2027/I sale',
        config: {
          legKind: 'premature-sale',
          marketFamily: 'pmap',
          marketSeriesId: 'A270324I22',
          marketSeriesName: '2027/I',
          saleDate: '2026-08-19',
          saleFaceHuf: 40_000
        }
      }
    ]

    const status = reconcileGovsecOfferingFolders(bundles, emptyListStatus())
    const folder = status.folders.find(
      (entry) => entry.systemKey === 'govsec:pmap:A270324I22'
    )
    expect(folder).toBeTruthy()
    expect(folder.name).toContain('PMÁP')
    expect(status.folderItemOrder[folder.id].sort()).toEqual(['buy-1', 'buy-2', 'sell-1'].sort())
    expect(
      countBuyLegsForPosition(bundles, {
        marketFamily: 'pmap',
        marketSeriesId: 'A270324I22'
      })
    ).toBe(2)
  })

  it('picks earliest buy as primary security leg, else earliest sell', () => {
    expect(
      pickPrimarySecurityLegId([
        {
          id: 'sell-early',
          instrumentType: 'investment',
          config: { legKind: 'premature-sale', saleDate: '2026-06-01' }
        },
        {
          id: 'buy-late',
          instrumentType: 'investment',
          config: { purchaseDate: '2026-03-01', principal: 50_000 }
        },
        {
          id: 'buy-early',
          instrumentType: 'investment',
          config: { purchaseDate: '2026-01-15', principal: 100_000 }
        }
      ])
    ).toBe('buy-early')

    expect(
      pickPrimarySecurityLegId([
        {
          id: 'sell-b',
          instrumentType: 'investment',
          config: { legKind: 'premature-sale', saleDate: '2026-08-01' }
        },
        {
          id: 'sell-a',
          instrumentType: 'investment',
          config: { legKind: 'premature-sale', saleDate: '2026-07-01' }
        }
      ])
    ).toBe('sell-a')
  })

  it('prunes empty auto-folders when no offering legs remain', () => {
    const seeded = reconcileGovsecOfferingFolders(
      [
        {
          id: 'buy-1',
          instrumentType: 'investment',
          config: {
            marketFamily: 'pmap',
            marketSeriesId: 'A270324I22',
            marketSeriesName: '2027/I',
            principal: 100_000
          }
        }
      ],
      emptyListStatus()
    )
    expect(seeded.folders.some((entry) => entry.systemKey === 'govsec:pmap:A270324I22')).toBe(
      true
    )

    const pruned = reconcileGovsecOfferingFolders([], seeded)
    expect(pruned.folders.some((entry) => entry.systemKey === 'govsec:pmap:A270324I22')).toBe(
      false
    )
  })
})
