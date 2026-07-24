import { describe, expect, it } from 'vitest'
import {
  MAX_RECEIPT_BYTES,
  detectImageFormat,
  readImageDimensions,
  validateReceiptBytes,
} from './validation'

/**
 * Format is sniffed from magic bytes only, dimensions are parsed from the header
 * (so an oversized image is rejected before any decode), and the allowlist keeps
 * SVG/executables out. These are the safety guarantees of Etapa 4A.
 */

function bytes(...vals: number[]): Uint8Array {
  return new Uint8Array(vals)
}

// Minimal but real headers with known 300×200 dimensions.
const PNG_300x200 = bytes(
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // signature
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, // IHDR
  0x00, 0x00, 0x01, 0x2c, // width 300
  0x00, 0x00, 0x00, 0xc8, // height 200
)
const JPEG_300x200 = bytes(
  0xff, 0xd8, // SOI
  0xff, 0xc0, 0x00, 0x11, 0x08, // SOF0, len 17, precision 8
  0x00, 0xc8, // height 200
  0x01, 0x2c, // width 300
  0x03, 0x01, 0x22, 0x00,
)
const WEBP_300x200 = bytes(
  0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00, // RIFF + size
  0x57, 0x45, 0x42, 0x50, // WEBP
  0x56, 0x50, 0x38, 0x58, // VP8X
  0x0a, 0x00, 0x00, 0x00, // chunk size
  0x00, 0x00, 0x00, 0x00, // flags + reserved
  0x2b, 0x01, 0x00, // width-1 = 299
  0xc7, 0x00, 0x00, // height-1 = 199
)

describe('detectImageFormat — magic bytes', () => {
  it('recognizes JPEG, PNG and WebP', () => {
    expect(detectImageFormat(JPEG_300x200)).toBe('jpeg')
    expect(detectImageFormat(PNG_300x200)).toBe('png')
    expect(detectImageFormat(WEBP_300x200)).toBe('webp')
  })

  it('rejects SVG, executables and other formats regardless of extension/MIME', () => {
    expect(detectImageFormat(bytes(0x3c, 0x3f, 0x78, 0x6d, 0x6c))).toBeNull() // <?xml (SVG)
    expect(detectImageFormat(bytes(0x3c, 0x73, 0x76, 0x67))).toBeNull() // <svg
    expect(detectImageFormat(bytes(0x4d, 0x5a, 0x90, 0x00))).toBeNull() // MZ (PE exe)
    expect(detectImageFormat(bytes(0x7f, 0x45, 0x4c, 0x46))).toBeNull() // ELF
    expect(detectImageFormat(bytes(0x47, 0x49, 0x46, 0x38, 0x39, 0x61))).toBeNull() // GIF89a
    expect(detectImageFormat(bytes(0x42, 0x4d))).toBeNull() // BMP
  })
})

describe('readImageDimensions — header parsing', () => {
  it('parses width/height for each format', () => {
    expect(readImageDimensions('png', PNG_300x200)).toEqual({ width: 300, height: 200 })
    expect(readImageDimensions('jpeg', JPEG_300x200)).toEqual({ width: 300, height: 200 })
    expect(readImageDimensions('webp', WEBP_300x200)).toEqual({ width: 300, height: 200 })
  })
})

describe('validateReceiptBytes', () => {
  it('accepts a valid, in-bounds raster image', () => {
    const r = validateReceiptBytes(PNG_300x200)
    expect(r.ok).toBe(true)
    expect(r.format).toBe('png')
    expect(r.dimensions).toEqual({ width: 300, height: 200 })
  })

  it('rejects an empty file', () => {
    expect(validateReceiptBytes(new Uint8Array(0)).error).toBe('empty_file')
  })

  it('rejects a file over the 12 MB ceiling without inspecting content', () => {
    const r = validateReceiptBytes(PNG_300x200, MAX_RECEIPT_BYTES + 1)
    expect(r.ok).toBe(false)
    expect(r.error).toBe('file_too_large')
  })

  it('rejects an unsupported format (e.g. SVG)', () => {
    const svg = bytes(0x3c, 0x73, 0x76, 0x67, 0x20)
    expect(validateReceiptBytes(svg).error).toBe('unsupported_format')
  })

  it('rejects a decompression-bomb resolution before decoding', () => {
    // 20000×20000 PNG header — over the dimension ceiling.
    const bomb = new Uint8Array(PNG_300x200)
    // width 20000 = 0x00004E20, height 20000 = 0x00004E20
    bomb.set([0x00, 0x00, 0x4e, 0x20], 16)
    bomb.set([0x00, 0x00, 0x4e, 0x20], 20)
    const r = validateReceiptBytes(bomb)
    expect(r.ok).toBe(false)
    expect(r.error).toBe('image_too_large')
  })

  it('rejects an over-40MP image even within the per-side ceiling', () => {
    const big = new Uint8Array(PNG_300x200)
    // 8000×8000 = 64 MP (each side < 12000, but total > 40 MP).
    big.set([0x00, 0x00, 0x1f, 0x40], 16)
    big.set([0x00, 0x00, 0x1f, 0x40], 20)
    expect(validateReceiptBytes(big).error).toBe('image_too_large')
  })
})
