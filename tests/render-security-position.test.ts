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

  it('renders a security card with leg lines and no duplicate control', () => {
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
            remainingFaceHuf: 1_000_000,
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
    expect(card?.querySelector('.security-face-amount .security-amount-value')?.textContent).toMatch(
      /1[\s\u00a0]?000[\s\u00a0]?000/
    )
    expect(card?.querySelector('.security-characteristic-amount .security-amount-value')).toBeTruthy()
    expect(card?.querySelectorAll('.security-leg-line')).toHaveLength(2)
    expect(card?.querySelector('.action-duplicate-folder')).toBeNull()
    expect(card?.querySelector('.action-edit-security')).toBeTruthy()
    expect(card?.querySelector('.action-delete-security')).toBeTruthy()
    expect(card?.querySelectorAll('.security-leg-actions .action-edit')).toHaveLength(2)
    expect(card?.querySelectorAll('.security-leg-actions .action-delete')).toHaveLength(2)
    expect(card?.querySelector('.security-leg-kind')?.textContent).toBe('Buy')
    expect(card?.querySelectorAll('.security-leg-kind')[1]?.textContent).toBe('Sell')
    expect(card?.querySelector('.security-leg-summary')?.textContent).toMatch(/^2026-11-23/)
    expect(card?.querySelector('.security-leg-summary')?.textContent).not.toMatch(/−|−|\+/)
    expect(card?.querySelectorAll('.security-leg-amount')[0]?.textContent).toMatch(/25/)
    expect(card?.querySelectorAll('.security-leg-summary')[1]?.textContent).toMatch(/^2026-12-01/)
    expect(card?.querySelectorAll('.security-leg-amount')[1]?.textContent).toMatch(/10/)
    expect(card?.dataset.dropTarget).toBe('root')
  })

  it('puts security actions in the sticky table action column', () => {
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
            amount: -1,
            direction: 'outflow',
            isSaleLeg: false,
            remainingFaceHuf: 1_000_000,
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
    expect(tbody.querySelector('tr.security-leg-row td[colspan="4"]')?.textContent).toMatch(
      /^Buy ·/
    )
  })
})
