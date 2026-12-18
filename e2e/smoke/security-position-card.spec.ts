import { expect, test } from '@playwright/test'

function seedSecurityPosition(page) {
  return page.addInitScript(() => {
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
}

test.describe('security position card (mobile)', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('renders systemKey offering as a security card, not a folder', async ({ page }) => {
    await seedSecurityPosition(page)
    await page.goto('./')
    await page.locator('#manage-pane-title').waitFor({ state: 'visible' })

    const card = page.locator('.flow-security-card').first()
    await expect(card).toBeVisible()
    await expect(card.locator('.flow-card-type')).toHaveText('security')
    await expect(card.locator('.security-leg-line')).toHaveCount(2)
    await expect(card.locator('.action-duplicate-folder')).toHaveCount(0)
    await expect(card.locator('.action-edit-security')).toBeVisible()
    await expect(card).toHaveAttribute('data-drop-target', 'root')
    await expect(
      page.locator('.flow-folder-card .folder-name', { hasText: 'DKJ D270331' })
    ).toHaveCount(0)
  })
})

test.describe('security position table (desktop)', () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  test('hosts security actions in sticky action-col', async ({ page }) => {
    await seedSecurityPosition(page)
    await page.goto('./')
    await page.locator('#manage-pane-title').waitFor({ state: 'visible' })

    const header = page.locator('tr.flow-security-row').first()
    await expect(header).toBeVisible()
    await expect(header).toHaveAttribute('data-drop-target', 'root')
    const actionCol = header.locator('td.action-col')
    await expect(actionCol.locator('.action-edit-security')).toBeVisible()
    const deleteBtn = actionCol.locator('.action-delete-security')
    await expect(deleteBtn).toBeVisible()

    const metrics = await page.evaluate(() => {
      const shell = document.querySelector('.table-shell')
      const del = document.querySelector('tr.flow-security-row .action-delete-security')
      if (!shell || !del) return null
      const sr = shell.getBoundingClientRect()
      const dr = del.getBoundingClientRect()
      return { margin: sr.right - dr.right, width: dr.width }
    })
    expect(metrics).toBeTruthy()
    expect(metrics.width).toBeGreaterThan(20)
    expect(metrics.margin).toBeGreaterThan(4)
  })
})
