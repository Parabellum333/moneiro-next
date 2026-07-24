import { test, expect } from '@playwright/test'

/**
 * Etapa 3C.6 — the currency converter through the /dev/fx-converter harness
 * (DEV/e2e only), driven by a deterministic provider so no live edge function or
 * auth is needed. Checks the result, source, missing state and — at every
 * breakpoint — no horizontal scroll.
 */
test.describe('fx converter', () => {
  test('converts, shows the source, handles a missing pair, no horizontal scroll', async ({ page }) => {
    await page.goto('/dev/fx-converter')

    // Default EUR → USD. The result is locale-formatted (dot or comma decimal);
    // the rate line is a raw decimal string; the source label is EN "ECB" / RO "BCE".
    await page.getByTestId('fx-convert').click()
    await expect(page.getByTestId('fx-result')).toContainText(/113[.,]92/)
    await expect(page.getByTestId('fx-rate')).toContainText('1 EUR = 1.1392 USD')
    await expect(page.getByTestId('fx-source')).toContainText(/ECB|BCE/)

    // No horizontal overflow while the result is shown.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflow).toBe(false)

    // An uncovered pair yields an explicit missing state (no invented rate).
    await page.getByTestId('fx-to').selectOption('MDL')
    await page.getByTestId('fx-convert').click()
    await expect(page.getByText(/Nu s-a găsit o rată|No rate found/)).toBeVisible()
  })

  test('swaps the currencies', async ({ page }) => {
    await page.goto('/dev/fx-converter')
    await page.getByTestId('fx-swap').click()
    await expect(page.getByTestId('fx-from')).toHaveValue('USD')
    await expect(page.getByTestId('fx-to')).toHaveValue('EUR')
  })
})
