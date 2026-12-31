import { expect, test } from '@playwright/test'
import { openWorkspace } from '../pages/workspace'

test.describe('inflation estimator UI smoke', () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  test('global selector sits below backup and refreshes the inflation chart status', async ({
    page
  }) => {
    await openWorkspace(page)

    const backup = page.locator('#export-json-button')
    const selector = page.locator('#inflation-algorithm-select')
    const chart = page.locator('#inflation-forecast-chart')
    const legend = page.locator('#inflation-forecast-legend')
    await expect(backup).toBeVisible()
    await expect(selector).toBeVisible()
    await expect(page.locator('#chart')).toBeVisible()
    await expect(page.locator('#range-start')).toBeVisible()
    await expect(page.locator('#range-end')).toBeVisible()
    await expect(legend).toBeVisible()
    await expect(legend).toContainText('KSH published')
    await expect(legend).toContainText('Selected estimate')
    await expect(legend).toContainText('MNB forecast')
    await expect(legend).toContainText('MNB range low')
    await expect(legend).toContainText('MNB range high')
    await expect(chart).toBeVisible()

    const backupBox = await backup.boundingBox()
    const selectorBox = await selector.boundingBox()
    const cashChartBox = await page.locator('#chart').boundingBox()
    const inflationChartBox = await chart.boundingBox()
    expect(backupBox && selectorBox && selectorBox.y).toBeGreaterThan(backupBox?.y ?? 0)
    expect(cashChartBox && inflationChartBox && inflationChartBox.y).toBeGreaterThan(
      cashChartBox?.y ?? 0
    )

    await selector.selectOption('locf')
    await expect(page.locator('#inflation-forecast-status')).toContainText('Model locf')
    await selector.selectOption('mean-reversion')
    await expect(page.locator('#inflation-forecast-status')).toContainText('Model mean-reversion')
  })
})
