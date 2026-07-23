import { test, expect } from '@playwright/test'

/**
 * Savings simulator (a new 3C.4 modal), exercised through the /dev/savings-sim
 * harness. Verifies the modal stays within the viewport with no horizontal
 * overflow and the tabs work, at every configured breakpoint (incl. phones).
 * The projection maths (weekly/biweekly contributions, independent compounding)
 * are covered exhaustively by the engine unit tests.
 */

async function openSim(page: import('@playwright/test').Page) {
  await page.goto('/dev/savings-sim')
  await page.getByTestId('open-sim').click()
  await expect(page.getByRole('dialog')).toBeVisible()
}

test.describe('savings simulator', () => {
  test('opens within the viewport with the page locked and no horizontal scroll', async ({ page }) => {
    await openSim(page)
    const bodyLocked = await page.evaluate(() => getComputedStyle(document.body).overflow === 'hidden')
    expect(bodyLocked).toBe(true)
    const fits = await page.evaluate(() => {
      const r = document.querySelector('[role="dialog"]')!.getBoundingClientRect()
      return r.top >= -1 && r.bottom <= window.innerHeight + 1
    })
    expect(fits).toBe(true)
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflow).toBe(false)
  })

  test('switches between the simulator and early-withdrawal tools', async ({ page }) => {
    await openSim(page)
    const dialog = page.getByRole('dialog')
    const tabs = dialog.locator('button[aria-pressed]')
    await expect(tabs).toHaveCount(2)
    // Early-withdrawal tab.
    await tabs.nth(1).click()
    await expect(tabs.nth(1)).toHaveAttribute('aria-pressed', 'true')
    // Back to the simulator.
    await tabs.nth(0).click()
    await expect(tabs.nth(0)).toHaveAttribute('aria-pressed', 'true')
    // A result value renders (the default 10000 balance formatted).
    await expect(dialog).toContainText('10')
  })
})
