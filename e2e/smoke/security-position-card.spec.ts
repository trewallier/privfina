import { expect, test } from '@playwright/test'

test.describe('security position card', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('renders systemKey offering as a security card, not a folder', async ({ page }) => {
    await page.addInitScript(() => {
      try {
        window.localStorage.clear()
      } catch {
        // ignore
      }
      const buy = {
        id: 'e2e-buy-1',
        instrumentType: 'investment',
        label: 'D270331',
        config: {
          marketFamily: 'dkj',
          marketSeriesId: 'D270331',
          marketSeriesName: 'D270331',
          productCode: 'dkj',
          principal: 1_000_000,
          purchaseDate: '2026-11-23',
          category: 'investment'
        },
        generatedFlows: [
          {
            id: 'e2e-buy-1-flow-0',
            date: '2026-11-23',
            amount: 25_297,
            direction: 'outflow',
            category: 'investment',
            description: 'Purchase',
            sourceInstrumentId: 'e2e-buy-1',
            sourceInstrumentType: 'investment'
          }
        ],
        productId: 'dkj',
        productSpecVersion: 'v2alpha4'
      }
      const sell = {
        id: 'e2e-sell-1',
        instrumentType: 'investment',
        label: 'D270331 sale',
        config: {
          legKind: 'premature-sale',
          marketFamily: 'dkj',
          marketSeriesId: 'D270331',
          marketSeriesName: 'D270331',
          saleDate: '2026-12-01',
          saleSettleDate: '2026-12-01',
          saleFaceHuf: 100_000,
          saleProceedsHuf: 10_000,
          category: 'investment'
        },
        generatedFlows: [
          {
            id: 'e2e-sell-1-flow-0',
            date: '2026-12-01',
            amount: 10_000,
            direction: 'inflow',
            category: 'investment',
            description: 'Premature sale',
            sourceInstrumentId: 'e2e-sell-1',
            sourceInstrumentType: 'investment'
          }
        ],
        productId: 'dkj',
        productSpecVersion: 'v2alpha4'
      }
      localStorage.setItem('privfina.instrument_bundles.v1', JSON.stringify([buy, sell]))
      localStorage.setItem(
        'privfina.list_status.v1',
        JSON.stringify({
          folders: [
            {
              id: 'e2e-sec-folder',
              name: 'DKJ D270331',
              collapsed: false,
              systemKey: 'govsec:dkj:D270331'
            }
          ],
          rootOrder: [{ kind: 'folder', id: 'e2e-sec-folder' }],
          folderItemOrder: {
            'e2e-sec-folder': ['e2e-buy-1', 'e2e-sell-1']
          }
        })
      )
      localStorage.setItem('privfina.one_time_cash_flows.v1', JSON.stringify([]))
      localStorage.setItem('privfina.recurring_cash_flows.v1', JSON.stringify([]))
    })

    await page.goto('./')
    await page.locator('#manage-pane-title').waitFor({ state: 'visible' })

    const card = page.locator('.flow-security-card').first()
    await expect(card).toBeVisible()
    await expect(card.locator('.flow-card-type')).toHaveText('security')
    await expect(card.locator('.security-leg-line')).toHaveCount(2)
    await expect(card.locator('.action-duplicate-folder')).toHaveCount(0)
    await expect(card.locator('.action-edit-security')).toBeVisible()
    await expect(
      page.locator('.flow-folder-card .folder-name', { hasText: 'DKJ D270331' })
    ).toHaveCount(0)
  })
})
