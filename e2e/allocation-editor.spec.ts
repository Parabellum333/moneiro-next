import { test, expect } from '@playwright/test'

/**
 * Manual many-to-many allocation editor, exercised through the real component in
 * the /dev/allocation-editor harness. Verifies the exact allocation math and
 * candidate filtering end-to-end in the browser: a valid split confirms, an
 * over-allocation is blocked, a partial allocation stays confirmable, and
 * incompatible-sign / different-currency / already-reconciled transactions are
 * never offered. The atomic DB write itself is covered by pgTAP + live checks.
 */

test.describe('allocation editor', () => {
  test('valid 60 + 40 = 100 enables confirm, 60 + 50 blocks it, 60 + 30 stays partial', async ({ page }) => {
    await page.goto('/dev/allocation-editor')
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()

    // Gate 34 — candidate occurred days render localized (ro runtime), never raw ISO.
    await expect(dialog).toContainText('23 iul. 2026')
    await expect(dialog).not.toContainText('2026-07-23')

    // Only compatible candidates are offered (same account, same currency, same
    // sign, not already reconciled).
    await expect(page.getByTestId('alloc-add-t60')).toBeVisible()
    await expect(page.getByTestId('alloc-add-t50')).toBeVisible()
    await expect(page.getByTestId('alloc-add-topp')).toHaveCount(0) // opposite sign
    await expect(page.getByTestId('alloc-add-teur')).toHaveCount(0) // different currency
    await expect(page.getByTestId('alloc-add-trec')).toHaveCount(0) // already reconciled

    // 60 + 40 = 100 → complete, no over-allocation, confirm enabled.
    await page.getByTestId('alloc-add-t60').click()
    await page.getByTestId('alloc-add-t40').click()
    await expect(page.getByTestId('alloc-remaining')).toHaveText(/0([.,]00)?/)
    await expect(page.getByTestId('alloc-over')).toHaveCount(0)
    await expect(page.getByTestId('alloc-confirm')).toBeEnabled()

    // Change the second allocation to 50 → 60 + 50 = 110 > 100 → over-allocated,
    // confirm disabled.
    await page.getByTestId('alloc-amount-t40').fill('50')
    await expect(page.getByTestId('alloc-over')).toBeVisible()
    await expect(page.getByTestId('alloc-confirm')).toBeDisabled()

    // Back to a partial 60 + 30 = 90 → not over, still confirmable (partial
    // allocation is allowed; the line stays unresolved).
    await page.getByTestId('alloc-amount-t40').fill('30')
    await expect(page.getByTestId('alloc-over')).toHaveCount(0)
    await expect(page.getByTestId('alloc-confirm')).toBeEnabled()
    await expect(page.getByTestId('alloc-remaining')).toHaveText(/10([.,]00)?/)
  })

  test('a per-transaction over-allocation beyond the effect is blocked', async ({ page }) => {
    await page.goto('/dev/allocation-editor')
    await page.getByTestId('alloc-add-t60').click()
    // 80 allocated to a transaction whose effect is only 60.
    await page.getByTestId('alloc-amount-t60').fill('80')
    await expect(page.getByTestId('alloc-confirm')).toBeDisabled()
  })

  test('cancel closes the editor without saving anything', async ({ page }) => {
    await page.goto('/dev/allocation-editor')
    await page.getByTestId('alloc-add-t60').click()
    await page.getByTestId('alloc-cancel').click()
    await expect(page.getByTestId('editor-closed')).toBeVisible()
  })

  test('fits the viewport with no horizontal page scroll', async ({ page }) => {
    await page.goto('/dev/allocation-editor')
    await expect(page.getByRole('dialog')).toBeVisible()
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflow).toBe(false)
  })
})
