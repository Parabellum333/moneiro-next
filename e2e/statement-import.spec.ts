import { test, expect } from '@playwright/test'

/**
 * Statement import pipeline, exercised through the /dev/statement-import harness.
 * Verifies that every format (CSV, OFX, QIF, CAMT.053) parses locally, in the
 * browser, AND — the security-critical guarantee — that the raw file content is
 * never sent over the network. The parser correctness itself is covered
 * exhaustively by the unit tests; this checks the end-to-end local pipeline.
 */

const FORMATS = ['csv', 'ofx', 'qif', 'camt'] as const

// A distinctive token that appears in every fixture's raw content.
const RAW_MARKER = 'Coffee Shop'

test.describe('local statement import', () => {
  test('parses each format locally with no raw file leaving the browser', async ({ page }) => {
    // Record every outgoing request body/URL to prove the raw file is not uploaded.
    const leaks: string[] = []
    page.on('request', (req) => {
      const url = req.url()
      if (url.includes(RAW_MARKER) || url.includes('Salary')) leaks.push(`url:${url}`)
      const body = req.postData()
      if (body && (body.includes(RAW_MARKER) || body.includes('1500.00'))) leaks.push(`body:${url}`)
    })

    await page.goto('/dev/statement-import')

    for (const fmt of FORMATS) {
      await page.getByTestId(`parse-${fmt}`).click()
      // Wait for the async worker pipeline to settle on this format.
      await expect(page.getByTestId('status')).toHaveText('ready')
      await expect(page.getByTestId('format')).toHaveText(fmt)
      await expect(page.getByTestId('picked')).toHaveText(fmt)
      // Both fixtures carry exactly two transactions.
      await expect(page.getByTestId('count')).toHaveText('2')
      // A 64-hex SHA-256 was computed locally.
      await expect(page.getByTestId('hash')).toHaveText(/^[0-9a-f]{64}$/)
      // The first line is the −12.50 debit in every fixture.
      await expect(page.getByTestId('first-amount')).toHaveText('-12.5')
    }

    expect(leaks, `raw statement content must never be sent over the network: ${leaks.join(', ')}`).toEqual([])
  })
})
