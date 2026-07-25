import { test, expect } from '@playwright/test'
import zlib from 'node:zlib'

/**
 * Etapa 4B — local OCR flow through the /dev/receipt-scan harness (DEV/e2e only).
 *
 *  - One REAL smoke-test (desktop only): the LocalOcrProvider reads a synthetic
 *    receipt end-to-end. It asserts a draft is produced, that the ONLY external
 *    requests are Tesseract assets, and that nothing about the receipt (bytes,
 *    hash, OCR text, extracted values) is ever sent — and no Supabase call.
 *  - Responsive checks at every breakpoint use the injected DETERMINISTIC
 *    provider (`?fake`), so heavy OCR never runs per-viewport.
 */

// Hosts allowed to serve Tesseract worker/core/traineddata assets.
const ASSET_HOSTS = ['tessdata.projectnaptha.com', 'cdn.jsdelivr.net', 'unpkg.com', 'raw.githubusercontent.com']
const captureBtn = /Folosește fotografia|Use photo/
const readBtn = /Citește bonul|Read receipt/
const continueBtn = /Continuă la verificare|Continue to review/

// --- tiny PNG encoder (solid image; text is drawn in-browser when needed) -----
const CRC = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(b: Buffer) {
  let c = 0xffffffff
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]!) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type), data])))
  return Buffer.concat([len, Buffer.from(type), data, crc])
}
function makePng(w: number, h: number) {
  const stride = w * 4 + 1
  const raw = Buffer.alloc(stride * h, 255)
  for (let y = 0; y < h; y++) raw[y * stride] = 0
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

test.describe('local receipt OCR', () => {
  test('reads a synthetic receipt on-device and sends nothing about it', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop-1440', 'the heavy real-OCR smoke-test runs once')
    test.setTimeout(120_000)

    const requests: { url: string; method: string; post: string | null }[] = []
    page.on('request', (r) => requests.push({ url: r.url(), method: r.method(), post: r.postData() }))

    await page.goto('/dev/receipt-scan')
    // The receipts namespace loads lazily (5A.1d), so wait for the picker input to
    // attach before feeding it a file.
    await page.locator('[data-testid="receipt-gallery-input"]').waitFor({ state: 'attached' })

    // Draw a clear synthetic receipt in the browser and feed it to the picker.
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas')
      canvas.width = 700
      canvas.height = 420
      const ctx = canvas.getContext('2d')!
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, 700, 420)
      ctx.fillStyle = '#000000'
      ctx.font = 'bold 60px monospace'
      ctx.fillText('MAGAZIN', 50, 110)
      ctx.font = 'bold 72px monospace'
      ctx.fillText('TOTAL 88.00', 50, 260)
      const blob: Blob = await new Promise((r) => canvas.toBlob((b) => r(b!), 'image/png'))
      const file = new File([blob], 'ocr-secret-fixture.png', { type: 'image/png' })
      const input = document.querySelector('[data-testid="receipt-gallery-input"]') as HTMLInputElement
      const dt = new DataTransfer()
      dt.items.add(file)
      input.files = dt.files
      input.dispatchEvent(new Event('change', { bubbles: true }))
    })

    await page.getByRole('button', { name: captureBtn }).click()
    await page.getByRole('button', { name: readBtn }).click()

    // Real OCR must finish (the "Continue" button only appears when ready).
    await page.getByRole('button', { name: continueBtn }).click({ timeout: 100_000 })

    // The extracted total surfaced to the (local) draft.
    const total = page.getByTestId('draft-total')
    await expect(total).toHaveText(/\d/)
    const totalText = (await total.textContent())!.trim()
    expect(totalText).toMatch(/88/)

    // Core privacy: nothing about the receipt (filename, OCR text, extracted
    // values, base64 bytes) appears in ANY request, and there is no Supabase
    // insert/upload (a write).
    for (const { url, method, post } of requests) {
      expect(url).not.toContain('ocr-secret-fixture')
      expect(url).not.toContain('MAGAZIN')
      expect(url).not.toContain('88.00')
      const isSupabaseWrite = /supabase|\/storage\/v1\/|\/rest\/v1\//.test(url) && ['POST', 'PUT', 'PATCH'].includes(method)
      expect(isSupabaseWrite, `unexpected Supabase write: ${url}`).toBe(false)
      if (post) {
        expect(post).not.toContain('MAGAZIN')
        expect(post).not.toContain('88.00')
        expect(post).not.toContain('ocr-secret-fixture')
        expect(post.toLowerCase()).not.toContain('base64')
      }
    }

    // The only NEW external requests from the receipt flow are Tesseract assets
    // (the app's own baseline auth host is allowed but never receives receipt data).
    // blob:/data: URLs (worker Blob URL, image blob) have an empty host — in-memory, not external.
    const external = [...new Set(requests.map((r) => new URL(r.url).hostname).filter((h) => h && h !== 'localhost' && h !== '127.0.0.1'))]
    const allowed = [...ASSET_HOSTS, 'placeholder.supabase.co']
    expect(external.filter((h) => !allowed.includes(h)), `unexpected external hosts: ${external.join(', ')}`).toEqual([])
  })

  test('drives the flow with the deterministic provider, no horizontal scroll', async ({ page }) => {
    await page.goto('/dev/receipt-scan?fake=1')
    await page.getByTestId('receipt-gallery-input').setInputFiles({
      name: 'plain.png',
      mimeType: 'image/png',
      buffer: makePng(500, 700),
    })
    await page.getByRole('button', { name: captureBtn }).click()
    await page.getByRole('button', { name: readBtn }).click()

    // No horizontal overflow while the draft preview is shown.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflow).toBe(false)

    // Continue produces the local draft (deterministic 12.50).
    await page.getByRole('button', { name: continueBtn }).click({ timeout: 15_000 })
    await expect(page.getByTestId('draft-total')).toHaveText('12.50')
  })
})
