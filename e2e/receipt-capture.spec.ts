import { test, expect } from '@playwright/test'
import zlib from 'node:zlib'

/**
 * Receipt capture pipeline, exercised through the /dev/receipt-capture harness
 * (DEV/e2e only — never in production). It drives the REAL on-device pipeline
 * (validate → decode → rotate → downscale → re-encode → hash) in Chromium and
 * asserts the security-critical guarantee: the raw image (its bytes, hash,
 * base64 or filename) NEVER appears in any network request, and no Supabase or
 * Storage call is made.
 */

// --- Minimal, dependency-free PNG encoder (gradient) -------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()
function crc32(buf: Buffer): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const typeBuf = Buffer.from(type, 'ascii')
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])))
  return Buffer.concat([len, typeBuf, data, crc])
}
function makePng(width: number, height: number): Buffer {
  const bpp = 4
  const stride = width * bpp + 1
  const raw = Buffer.alloc(stride * height)
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0 // filter: none
    for (let x = 0; x < width; x++) {
      const o = y * stride + 1 + x * bpp
      raw[o] = (x * 255) / width
      raw[o + 1] = (y * 255) / height
      raw[o + 2] = 128
      raw[o + 3] = 255
    }
  }
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // colour type RGBA
  const idat = zlib.deflateSync(raw)
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))])
}

const FIXTURE_NAME = 'receipt-secret-fixture.png'
const useBtn = /Folosește fotografia|Use photo/
const rotateBtn = /Rotește|Rotate/

test.describe('local receipt capture', () => {
  test('processes a photo on-device and never sends the raw image over the network', async ({ page }) => {
    const requests: { url: string; post: string | null }[] = []
    page.on('request', (req) => requests.push({ url: req.url(), post: req.postData() }))

    await page.goto('/dev/receipt-capture')

    // Feed a real 2600×1800 image straight into the modal's picker.
    await page.getByTestId('receipt-gallery-input').setInputFiles({
      name: FIXTURE_NAME,
      mimeType: 'image/png',
      buffer: makePng(2600, 1800),
    })

    // The private, on-device notice is shown.
    await expect(page.getByText(/Procesat[ăa] pe acest dispozitiv|Processed on this device/)).toBeVisible()

    await page.getByRole('button', { name: useBtn }).click()

    const sha = page.getByTestId('result-sha')
    await expect(sha).toHaveText(/^[0-9a-f]{64}$/, { timeout: 15_000 })
    const hash = (await sha.textContent())!.trim()

    // Downscaled to the max side, re-encoded to a supported type.
    const dims = (await page.getByTestId('result-dims').textContent())!.trim()
    const [w, h] = dims.split('x').map((n) => Number(n))
    expect(Math.max(w!, h!)).toBeLessThanOrEqual(2400)
    expect(w).toBe(2400) // 2600 → 2400 on the long side (no upscale)
    await expect(page.getByTestId('result-mime')).toHaveText(/image\/(webp|jpeg)/)

    // No horizontal overflow at this breakpoint.
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    )
    expect(overflow).toBe(false)

    // The raw image never leaves the browser: no request carries its hash,
    // filename or a base64 blob, and nothing touches Supabase/Storage.
    for (const { url, post } of requests) {
      expect(url).not.toContain(hash)
      expect(url).not.toContain(FIXTURE_NAME)
      expect(url).not.toMatch(/supabase|\/storage\/v1\/|\/rest\/v1\//)
      if (post) {
        expect(post).not.toContain(hash)
        expect(post).not.toContain(FIXTURE_NAME)
        expect(post.toLowerCase()).not.toContain('base64')
      }
    }
  })

  test('rotation is applied on-device before encoding', async ({ page }) => {
    await page.goto('/dev/receipt-capture')
    await page.getByTestId('receipt-gallery-input').setInputFiles({
      name: FIXTURE_NAME,
      mimeType: 'image/png',
      buffer: makePng(2600, 1800), // landscape
    })
    await page.getByRole('button', { name: rotateBtn }).click() // → portrait
    await page.getByRole('button', { name: useBtn }).click()

    await expect(page.getByTestId('result-sha')).toHaveText(/^[0-9a-f]{64}$/, { timeout: 15_000 })
    const dims = (await page.getByTestId('result-dims').textContent())!.trim()
    const [w, h] = dims.split('x').map((n) => Number(n))
    // After a 90° rotation the long side is now the height.
    expect(h!).toBeGreaterThan(w!)
    expect(h!).toBeLessThanOrEqual(2400)
  })
})
