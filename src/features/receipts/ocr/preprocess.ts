/**
 * Local OCR preprocessing (Etapa 4B). Reuses the 4A processed photo and derives
 * an ENHANCED variant only when asked (or on very low confidence): grayscale,
 * contrast, gentle binarization and a mild sharpen. The original photo is never
 * modified, and derived variants live only in memory for the current run.
 */

export interface OcrEnhanceOptions {
  /** Contrast amount in [-255, 255]. */
  contrast: number
  /** When true, binarize around `threshold`. */
  binarize: boolean
  /** Binarization threshold 0..255. */
  threshold: number
}

export const DEFAULT_ENHANCE: OcrEnhanceOptions = { contrast: 60, binarize: true, threshold: 160 }

/**
 * Pure pixel filter: grayscale → contrast → optional threshold. Mutates the
 * RGBA buffer in place (alpha preserved). Unit-tested without a canvas.
 */
export function ocrFilterPixels(data: Uint8ClampedArray, opts: OcrEnhanceOptions): void {
  const c = Math.max(-255, Math.min(255, opts.contrast))
  const factor = (259 * (c + 255)) / (255 * (259 - c))
  for (let i = 0; i < data.length; i += 4) {
    const gray = 0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]!
    let v = factor * (gray - 128) + 128
    if (opts.binarize) v = v >= opts.threshold ? 255 : 0
    const clamped = v < 0 ? 0 : v > 255 ? 255 : v
    data[i] = clamped
    data[i + 1] = clamped
    data[i + 2] = clamped
    // alpha (i+3) untouched
  }
}

interface AnyCanvas {
  width: number
  height: number
  getContext(type: '2d'): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null
}

function createCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height)
  const el = document.createElement('canvas')
  el.width = width
  el.height = height
  return el as unknown as AnyCanvas
}

async function toBlob(canvas: AnyCanvas): Promise<Blob> {
  if ('convertToBlob' in canvas) return (canvas as OffscreenCanvas).convertToBlob({ type: 'image/png' })
  return new Promise<Blob>((resolve, reject) =>
    (canvas as unknown as HTMLCanvasElement).toBlob((b) => (b ? resolve(b) : reject(new Error('encode_failed'))), 'image/png'),
  )
}

/**
 * Produces an enhanced, OCR-friendly PNG from an image blob, entirely on-device.
 * Returns the original blob unchanged if canvas is unavailable.
 */
export async function enhanceForOcr(blob: Blob, opts: OcrEnhanceOptions = DEFAULT_ENHANCE): Promise<Blob> {
  if (typeof createImageBitmap !== 'function') return blob
  const bitmap = await createImageBitmap(blob)
  try {
    const canvas = createCanvas(bitmap.width, bitmap.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) return blob
    ctx.drawImage(bitmap, 0, 0)
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
    ocrFilterPixels(image.data, opts)
    ctx.putImageData(image, 0, 0)
    return await toBlob(canvas)
  } finally {
    bitmap.close()
  }
}
