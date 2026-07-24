import type { ReceiptImageFormat } from './types'

/**
 * Safe, on-device validation for receipt images. Everything here is pure and
 * byte-based: the real format is sniffed from magic bytes (never the extension
 * or the browser-declared MIME), dimensions are read from the file header so an
 * oversized "decompression bomb" is rejected BEFORE any full decode allocates
 * memory, and only a strict raster allowlist (JPEG/PNG/WebP) is accepted — which
 * inherently rejects SVG and every executable/markup format.
 */

/** Hard byte ceiling for an accepted receipt image. */
export const MAX_RECEIPT_BYTES = 12 * 1024 * 1024 // 12 MB
/** Longest side we will accept before decoding. */
export const MAX_RECEIPT_DIMENSION = 12_000 // px
/** Total pixel ceiling — the decompression-bomb guard (~40 MP). */
export const MAX_RECEIPT_PIXELS = 40_000_000

export type ReceiptValidationErrorCode =
  | 'empty_file'
  | 'file_too_large'
  | 'unsupported_format'
  | 'image_too_large'
  | 'decode_failed'
  | 'camera_denied'
  | 'processing_failed'

export interface ReceiptDimensions {
  width: number
  height: number
}

export interface ReceiptValidationResult {
  ok: boolean
  format?: ReceiptImageFormat
  dimensions?: ReceiptDimensions
  error?: ReceiptValidationErrorCode
}

const startsWith = (bytes: Uint8Array, sig: number[], offset = 0): boolean =>
  bytes.length >= offset + sig.length && sig.every((b, i) => bytes[offset + i] === b)

/**
 * Sniffs the real image format from magic bytes. Returns null for anything not
 * in the raster allowlist — including SVG (`<?xml`/`<svg`), GIF, BMP, TIFF, PDF
 * and any executable (MZ/ELF/…). The extension and MIME are never consulted.
 */
export function detectImageFormat(bytes: Uint8Array): ReceiptImageFormat | null {
  // JPEG: FF D8 FF
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'jpeg'
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png'
  // WebP: 'RIFF' .... 'WEBP'
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) {
    return 'webp'
  }
  return null
}

const readU16BE = (b: Uint8Array, o: number) => (b[o]! << 8) | b[o + 1]!
const readU16LE = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8)
const readU32BE = (b: Uint8Array, o: number) =>
  ((b[o]! << 24) | (b[o + 1]! << 16) | (b[o + 2]! << 8) | b[o + 3]!) >>> 0
const readU24LE = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16)

/** PNG: width/height are the two big-endian u32s in IHDR (offset 16 and 20). */
function pngDimensions(b: Uint8Array): ReceiptDimensions | null {
  if (b.length < 24) return null
  return { width: readU32BE(b, 16), height: readU32BE(b, 20) }
}

/** JPEG: walk the marker segments to the first Start-Of-Frame (SOFn). */
function jpegDimensions(b: Uint8Array): ReceiptDimensions | null {
  let o = 2 // skip SOI (FF D8)
  while (o + 9 < b.length) {
    if (b[o] !== 0xff) return null
    let marker = b[o + 1]!
    // Skip fill bytes (0xFF padding).
    while (marker === 0xff && o + 1 < b.length) {
      o += 1
      marker = b[o + 1]!
    }
    // Standalone markers without a length payload.
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      o += 2
      continue
    }
    const len = readU16BE(b, o + 2)
    if (len < 2) return null
    // SOF markers carrying dimensions (exclude DHT C4, JPG C8, DAC CC).
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
    if (isSof) {
      if (o + 9 >= b.length) return null
      const height = readU16BE(b, o + 5)
      const width = readU16BE(b, o + 7)
      return { width, height }
    }
    o += 2 + len
  }
  return null
}

/** WebP: VP8 (lossy), VP8L (lossless) and VP8X (extended) canvas dimensions. */
function webpDimensions(b: Uint8Array): ReceiptDimensions | null {
  if (b.length < 30) return null
  const fourcc = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!)
  if (fourcc === 'VP8 ') {
    // 16-bit width/height (14 significant bits) after the 3-byte start code.
    const width = readU16LE(b, 26) & 0x3fff
    const height = readU16LE(b, 28) & 0x3fff
    return { width, height }
  }
  if (fourcc === 'VP8L') {
    // 1-byte signature (0x2f) then 14-bit width and height, minus one.
    const b1 = b[21]!
    const b2 = b[22]!
    const b3 = b[23]!
    const b4 = b[24]!
    const width = 1 + (((b2 & 0x3f) << 8) | b1)
    const height = 1 + (((b4 & 0x0f) << 10) | (b3 << 2) | ((b2 & 0xc0) >> 6))
    return { width, height }
  }
  if (fourcc === 'VP8X') {
    // 24-bit canvas width-1 / height-1 (little-endian) at offset 24 / 27.
    const width = 1 + readU24LE(b, 24)
    const height = 1 + readU24LE(b, 27)
    return { width, height }
  }
  return null
}

/** Reads image dimensions from the header alone (no decode). */
export function readImageDimensions(format: ReceiptImageFormat, bytes: Uint8Array): ReceiptDimensions | null {
  switch (format) {
    case 'png':
      return pngDimensions(bytes)
    case 'jpeg':
      return jpegDimensions(bytes)
    case 'webp':
      return webpDimensions(bytes)
  }
}

/**
 * Full pre-decode validation: non-empty, within the byte ceiling, a real
 * allowlisted raster format, and within the dimension/pixel ceilings. Never
 * decodes the image and never touches its metadata/text.
 */
export function validateReceiptBytes(bytes: Uint8Array, byteSize = bytes.byteLength): ReceiptValidationResult {
  if (byteSize <= 0 || bytes.byteLength === 0) return { ok: false, error: 'empty_file' }
  if (byteSize > MAX_RECEIPT_BYTES) return { ok: false, error: 'file_too_large' }

  const format = detectImageFormat(bytes)
  if (!format) return { ok: false, error: 'unsupported_format' }

  const dimensions = readImageDimensions(format, bytes)
  if (!dimensions || dimensions.width <= 0 || dimensions.height <= 0) {
    // A recognized magic number but an unreadable/zero header is untrusted.
    return { ok: false, error: 'decode_failed', format }
  }
  if (
    dimensions.width > MAX_RECEIPT_DIMENSION ||
    dimensions.height > MAX_RECEIPT_DIMENSION ||
    dimensions.width * dimensions.height > MAX_RECEIPT_PIXELS
  ) {
    return { ok: false, error: 'image_too_large', format, dimensions }
  }

  return { ok: true, format, dimensions }
}
