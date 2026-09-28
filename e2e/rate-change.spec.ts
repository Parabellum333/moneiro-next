import { test, expect } from '@playwright/test'

/**
 * Variable-rate change flow, exercised through the /dev/rate-change harness (the
 * real RateChangeModal wired to an in-memory rate history — no auth or database).
 * Runs at every configured breakpoint, so the modal is verified on phones too.
 * Elements are located structurally to stay independent of the UI locale.
 */

async function openForm(page: import('@playwright/test').Page) {
  await page.goto('/dev/rate-change')
  await page.getByTestId('open-rate-change').click()
  await expect(page.getByRole('dialog')).toBeVisible()
}

test.describe('variable rate change', () => {
  test('records a change and shows it in the ordered history', async ({ page }) => {
    await openForm(page)
    await expect(page.getByTestId('rate-row')).toHaveCount(1)

    const dialog = page.getByRole('dialog')
    await dialog.locator('input[type="date"]').fill('2026-06-01')
    await dialog.locator('input[inputmode="decimal"]').fill('11')
    // The primary action is the last button in the dialog (after close + cancel).
    await dialog.locator('button').last().click()

    await expect(page.getByRole('dialog')).toBeHidden()
    await expect(page.getByTestId('rate-row')).toHaveCount(2)
    // Gate 34 — the dev harness renders the stored day localized (ro runtime), never raw ISO.
    await expect(page.getByTestId('rate-list')).toContainText('1 iun. 2026')
    await expect(page.getByTestId('rate-list')).not.toContainText('2026-06-01')
  })

  test('rejects a duplicate effective date without adding a row', async ({ page }) => {
    await openForm(page)
    const dialog = page.getByRole('dialog')
    await dialog.locator('input[type="date"]').fill('2026-01-15') // already in history
    await dialog.locator('input[inputmode="decimal"]').fill('11')
    await dialog.locator('button').last().click()

    // Stays open, still one row.
    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.getByTestId('rate-row')).toHaveCount(1)
  })

  test('keeps the modal within the viewport with the page locked', async ({ page }) => {
    await openForm(page)
    const bodyLocked = await page.evaluate(
      () => getComputedStyle(document.body).overflow === 'hidden',
    )
    expect(bodyLocked).toBe(true)
    const fits = await page.evaluate(() => {
      const r = document.querySelector('[role="dialog"]')!.getBoundingClientRect()
      return r.top >= -1 && r.bottom <= window.innerHeight + 1
    })
    expect(fits).toBe(true)
  })
})
