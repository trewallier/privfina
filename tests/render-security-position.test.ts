/**
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest'
import {
  appendSecurityPositionCard,
  appendSecurityPositionTableRows,
  isSecurityPositionFolder
} from '../public/render-security-position.js'

describe('security position card chrome (ADR 0059)', () => {
  it('detects systemKey folders as security positions', () => {
    expect(isSecurityPositionFolder({ id: 'f1', name: 'User', systemKey: null })).toBe(false)
    expect(
      isSecurityPositionFolder({ id: 'f2', name: 'DKJ', systemKey: 'govsec:dkj:D270331' })
    ).toBe(true)
  })

  it('renders labeled face/net, toolbar actions, and nowrap leg cash', () => {
    const container = document.createElement('div')
    appendSecurityPositionCard(
      container,
      {
        folder: {
          id: 'folder-1',
          name: 'DKJ D270331',
          systemKey: 'govsec:dkj:D270331',
          included: true,
          collapsed: false
        },
        items: [
          {
            id: 'buy-1',
            type: 'investment',
            label: 'D270331',
            startOrDate: '2026-11-23',
            endOrCount: '2027-03-31 (2 flows)',
            amount: -25_297,
            direction: 'outflow',
            isSaleLeg: false,
            remainingFaceHuf: 900_000,
            originalFaceHuf: 1_000_000,
            category: 'investment'
          },
          {
            id: 'sell-1',
            type: 'investment-sale',
            label: 'D270331 sale',
            startOrDate: '2026-12-01',
            endOrCount: 'Sold 2026-12-01',
            amount: 10_000,
            direction: 'inflow',
            isSaleLeg: true,
            saleSettleDate: '2026-12-01',
            saleFaceHuf: 100_000,
            category: 'investment'
          }
        ]
      },
      {},
      { enabled: false },
      0
    )

    const card = container.querySelector('.flow-security-card')
    expect(card).toBeTruthy()
    expect(card?.querySelector('.flow-card-type')?.textContent).toBe('security')
    expect(card?.querySelector('.flow-card-title')?.textContent).toBe('DKJ D270331')
    expect(card?.querySelector('.flow-card-title')?.getAttribute('title')).toBe('DKJ D270331')

    const faceLabels = [...(card?.querySelectorAll('.security-face-amount .security-amount-label') || [])]
      .map((node) => node.textContent)
    const netLabels = [
      ...(card?.querySelectorAll('.security-characteristic-amount .security-amount-label') || [])
    ].map((node) => node.textContent)
    expect(faceLabels).toEqual(['face'])
    expect(netLabels).toEqual(['net'])
    expect(card?.querySelector('.security-face-amount .security-amount-value')?.textContent).toMatch(
      /900[\s\u00a0]?000/
    )

    const toolbar = card?.querySelector('.security-position-toolbar')
    expect(toolbar?.querySelector('.action-edit-security')).toBeTruthy()
    expect(toolbar?.querySelector('.action-delete-security')).toBeTruthy()
    expect(card?.querySelector('.security-position-header .action-delete-security')).toBeNull()

    expect(card?.querySelectorAll('.security-leg-line')).toHaveLength(2)
    expect(card?.querySelector('.action-duplicate-folder')).toBeNull()
    expect(card?.querySelector('.security-leg-kind')?.textContent).toBe('Buy')
    expect(card?.querySelectorAll('.security-leg-kind')[1]?.textContent).toBe('Sell')

    const buyMeta = card?.querySelector('.security-leg-summary')
    expect(buyMeta?.textContent).toMatch(/^2026-11-23/)
    expect(buyMeta?.textContent).toMatch(/rem/)
    // Money lives in `.security-leg-amount`, not meta (signed + / − amounts).
    expect(buyMeta?.textContent).not.toMatch(/[+\u2212]\d/)
    expect(buyMeta?.getAttribute('title')).toContain('rem')

    const buyAmount = card?.querySelectorAll('.security-leg-amount')[0]?.textContent || ''
    expect(buyAmount).toMatch(/25/)
    expect(buyAmount).toMatch(/[+\u2212]/)
    expect(card?.querySelectorAll('.security-leg-summary')[1]?.textContent).toMatch(/^2026-12-01/)
    expect(card?.querySelectorAll('.security-leg-summary')[1]?.textContent).toMatch(/face/)
    expect(card?.querySelectorAll('.security-leg-amount')[1]?.textContent).toMatch(/10/)
    expect(card?.dataset.dropTarget).toBe('root')
  })

  it('marks fully sold buys with a sold face hint', () => {
    const container = document.createElement('div')
    appendSecurityPositionCard(
      container,
      {
        folder: {
          id: 'folder-sold',
          name: 'DKJ D260527',
          systemKey: 'govsec:dkj:D260527',
          included: true,
          collapsed: false
        },
        items: [
          {
            id: 'buy-sold',
            type: 'investment',
            label: 'D260527',
            startOrDate: '2026-02-09',
            amount: -1_966_624,
            direction: 'outflow',
            isSaleLeg: false,
            remainingFaceHuf: 0,
            originalFaceHuf: 2_000_000,
            category: 'investment'
          }
        ]
      },
      {},
      { enabled: false },
      0
    )

    const summary = container.querySelector('.security-leg-summary')
    expect(summary?.textContent).toMatch(/sold/)
    expect(summary?.textContent).toMatch(/face/)
    expect(summary?.getAttribute('title')).toMatch(/sold/)
  })

  it('puts security actions in the sticky table action column with meta-only labels', () => {
    const tbody = document.createElement('tbody')
    appendSecurityPositionTableRows(
      tbody,
      {
        folder: {
          id: 'folder-1',
          name: 'DKJ D270331',
          systemKey: 'govsec:dkj:D270331',
          included: true,
          collapsed: false
        },
        items: [
          {
            id: 'buy-1',
            type: 'investment',
            label: 'D270331',
            startOrDate: '2026-11-23',
            amount: -25_297,
            direction: 'outflow',
            isSaleLeg: false,
            remainingFaceHuf: 1_000_000,
            originalFaceHuf: 1_000_000,
            category: 'investment'
          }
        ]
      },
      {},
      { enabled: false },
      0
    )

    const header = tbody.querySelector('tr.flow-security-row')
    const actionCol = header?.querySelector('td.action-col')
    expect(actionCol?.querySelector('.action-toggle-folder-include')).toBeTruthy()
    expect(actionCol?.querySelector('.action-edit-security')).toBeTruthy()
    expect(actionCol?.querySelector('.action-delete-security')).toBeTruthy()
    expect(header?.querySelector('.security-position-header .action-delete-security')).toBeNull()
    expect(actionCol?.querySelector('.action-duplicate-folder')).toBeNull()
    expect(header?.dataset.dropTarget).toBe('root')
    expect(tbody.querySelector('tr.security-leg-row td')?.textContent).toBe('buy')
    const labelCell = tbody.querySelector('tr.security-leg-row td[colspan="4"]')
    expect(labelCell?.textContent).toMatch(/^Buy ·/)
    expect(labelCell?.textContent).not.toMatch(/25/)
    expect(tbody.querySelector('tr.security-leg-row td:nth-child(3)')?.textContent).toMatch(/25/)
  })
})
