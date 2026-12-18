import { expect, test } from '@playwright/test'
import { openCommercialInvestmentComposerDesktop } from '../pages/composer'
import { openWorkspace } from '../pages/workspace'

test.describe('commercial investment sell open', () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  test('opens the commercial investment composer with sell face controls', async ({ page }) => {
    await openWorkspace(page)
    await openCommercialInvestmentComposerDesktop(page)

    const productSelect = page.locator('#commercial-investment-product')
    await expect(productSelect).toBeVisible()
    const optionCount = await productSelect.locator('option').count()
    expect(optionCount).toBeGreaterThan(1)

    // Sell chrome is present for ADR 0059 face-in / sell-all (may stay hidden until a transferable product is selected).
    await expect(page.locator('#commercial-investment-sale-face')).toBeAttached()
    await expect(page.locator('#commercial-investment-sale-all')).toBeAttached()
    await expect(page.locator('#commercial-investment-buy-section')).toBeAttached()

    await page.locator('#commercial-investment-box summary').first().click()
    await expect(page.locator('#commercial-investment-form')).toBeHidden()
  })
})
