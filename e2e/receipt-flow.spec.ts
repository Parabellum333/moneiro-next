import { test, expect } from '@playwright/test'
import zlib from 'node:zlib'

/**
 * Etapa 4C — the full verified-receipt flow through the /dev/receipt-flow harness
 * (DEV/e2e only): capture → deterministic local OCR → review → confirm → saved.
 * The FX provider and the save are injected (no backend), so the whole flow runs
 * offline. Asserts: the flow completes, no horizontal scroll at any breakpoint,
 * and nothing about the receipt (bytes, OCR text, extracted values, base64) is
 * ever sent in a request.
 */

const captureBtn = /Folosește fotografia|Use photo/
const readBtn = /Citește bonul|Read receipt/
const continueBtn = /Continuă la verificare|Continue to review/

// --- tiny solid-PNG encoder (a valid image for the capture pipeline) ----------
const CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 }
  return t
})()
function crc32(b: Buffer) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]!) & 0xff]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length)
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type), data])))
  return Buffer.concat([len, Buffer.from(type), data, crc])
}
function makePng(w: number, h: number) {
  const stride = w * 4 + 1
  const raw = Buffer.alloc(stride * h, 255)
  for (let y = 0; y < h; y++) raw[y * stride] = 0
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}

test.describe('verified receipt flow', () => {
  test('capture → OCR → review → confirm, no PII sent, no horizontal scroll', async ({ page }) => {
    const requests: { url: string; method: string; post: string | null }[] = []
    page.on('request', (r) => requests.push({ url: r.url(), method: r.method(), post: r.postData() }))

    await page.goto('/dev/receipt-flow')

    await page.getByTestId('receipt-gallery-input').setInputFiles({ name: 'flow-secret.png', mimeType: 'image/png', buffer: makePng(500, 700) })
    await page.getByRole('button', { name: captureBtn }).click()
    await page.getByRole('button', { name: readBtn }).click()
    await page.getByRole('button', { name: continueBtn }).click({ timeout: 15_000 })

    // Review step 1 → 2 → 3, then save.
    await expect(page.getByTestId('receipt-step-receipt')).toBeVisible()
    await expect(page.getByTestId('receipt-total')).toHaveValue('88.00')
    await page.getByTestId('receipt-next').click()
    await page.getByTestId('receipt-account').selectOption('acc-ron')
    await page.getByTestId('receipt-next').click()
    await expect(page.getByTestId('receipt-step-confirm')).toBeVisible()

    // No horizontal overflow at the confirm step.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
    expect(overflow).toBe(false)

    await page.getByTestId('receipt-save').click()
    await expect(page.getByTestId('flow-saved')).toHaveText('rcpt-1')
    await expect(page.getByTestId('flow-charge')).toHaveText('88.00')

    // Privacy: nothing about the receipt leaves the browser in any request.
    for (const { url, post } of requests) {
      expect(url).not.toContain('flow-secret')
      expect(url).not.toContain('MAGAZIN')
      if (post) {
        expect(post).not.toContain('MAGAZIN')
        expect(post).not.toContain('TOTAL 88')
        expect(post.toLowerCase()).not.toContain('base64')
        expect(post).not.toContain('data:image')
      }
    }
  })

  test('cross-currency EUR→USD→MDL keeps the two conversions separate', async ({ page }) => {
    const requests: { url: string; post: string | null }[] = []
    page.on('request', (r) => requests.push({ url: r.url(), post: r.postData() }))

    await page.goto('/dev/receipt-flow?xc=1')
    await page.getByTestId('receipt-gallery-input').setInputFiles({ name: 'xc-secret.png', mimeType: 'image/png', buffer: makePng(500, 700) })
    await page.getByRole('button', { name: captureBtn }).click()
    await page.getByRole('button', { name: readBtn }).click()
    await page.getByRole('button', { name: continueBtn }).click({ timeout: 15_000 })

    // The receipt keeps its EUR total; pick the USD account.
    await expect(page.getByTestId('receipt-total')).toHaveValue('100.00')
    await page.getByTestId('receipt-next').click()
    await page.getByTestId('receipt-account').selectOption('acc-usd')
    await page.getByTestId('receipt-next').click()
    await expect(page.getByTestId('receipt-step-confirm')).toBeVisible()

    // The receipt→account (EUR→USD) charge, its source and the reference-rate
    // warning are all visible.
    await expect(page.getByTestId('receipt-charge-amount')).toContainText(/108/)
    await expect(page.getByText(/Estimate|Estimare/)).toBeVisible()
    await expect(page.getByText(/ECB|BCE/).first()).toBeVisible()

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
    expect(overflow).toBe(false)

    await page.getByTestId('receipt-save').click()
    await expect(page.getByTestId('flow-saved')).toHaveText('rcpt-1')
    // receipt→account and account→base are kept SEPARATE in the saved payload.
    await expect(page.getByTestId('flow-charge')).toContainText(/108/) // EUR→USD charge
    await expect(page.getByTestId('flow-base')).toContainText(/17\.6/) // USD→MDL base rate

    for (const { url, post } of requests) {
      expect(url).not.toContain('xc-secret')
      if (post) {
        expect(post.toLowerCase()).not.toContain('base64')
        expect(post).not.toContain('data:image')
      }
    }
  })
})
