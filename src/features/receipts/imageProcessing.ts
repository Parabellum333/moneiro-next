import type { ProcessedReceiptImage, ReceiptOutputMimeType, ReceiptProcessHooks, ReceiptProcessOptions } from './types'
import { computeOutputGeometry, normalizeQuarterTurns } from './imageMath'

/**
 * On-device pixel pipeline: decode (with EXIF orientation applied), apply the
 * manual rotation and crop, downscale without upscaling, re-encode (which strips
 * ALL metadata) and hash. Uses OffscreenCanvas in a worker and a plain canvas on
 * the main thread. Nothing here uploads, stores, or reads embedded text — the
 * bytes only ever move between an ArrayBuffer, a canvas and a Blob.
 *
 * The canvas-dependent parts run in a real browser (verified by Playwright); the
 * pure geometry lives in imageMath.ts and the hash below is testable under jsdom.
 */

/** The processed image data, minus the object URL (created by the caller on the
 *  main thread, since a worker's blob URL is not usable in the document). */
export type ProcessedReceiptData = Omit<ProcessedReceiptImage, 'objectUrl'>

class ReceiptAbortError extends Error {
  constructor() {
    super('aborted')
    this.name = 'AbortError'
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ReceiptAbortError()
}

/** Lowercase hex SHA-256 via Web Crypto (available on main thread and in workers). */
export async function sha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const view = data instanceof Uint8Array ? new Uint8Array(data) : new Uint8Array(data.slice(0))
  const digest = await crypto.subtle.digest('SHA-256', view)
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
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

async function canvasToBlob(canvas: AnyCanvas, type: ReceiptOutputMimeType, quality: number): Promise<Blob> {
  if ('convertToBlob' in canvas && typeof (canvas as OffscreenCanvas).convertToBlob === 'function') {
    return (canvas as OffscreenCanvas).convertToBlob({ type, quality })
  }
  return new Promise<Blob>((resolve, reject) => {
    ;(canvas as unknown as HTMLCanvasElement).toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('encode_failed'))),
      type,
      quality,
    )
  })
}

/** Decodes bytes into an ImageBitmap with EXIF orientation already applied. */
async function decodeOriented(blob: Blob): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image' })
  } catch {
    // Some engines reject the option object; retry without it.
    return createImageBitmap(blob)
  }
}

/**
 * Runs the full pipeline for a set of original bytes + transform options and
 * returns the processed data (blob + metadata + hash). The output is always a
 * freshly-encoded image, so no source metadata (EXIF/GPS/…) survives.
 */
export async function processReceiptBuffer(
  buffer: ArrayBuffer,
  options: ReceiptProcessOptions,
  hooks?: ReceiptProcessHooks,
): Promise<ProcessedReceiptData> {
  const { signal, onProgress } = hooks ?? {}
  throwIfAborted(signal)
  onProgress?.(0.05)

  const sourceBlob = new Blob([buffer])
  const bitmap = await decodeOriented(sourceBlob)
  throwIfAborted(signal)
  onProgress?.(0.4)

  try {
    const turns = normalizeQuarterTurns(options.transform.rotationQuarterTurns)
    const geometry = computeOutputGeometry(
      { width: bitmap.width, height: bitmap.height },
      turns,
      options.maxSide,
      options.transform.crop,
    )

    // Draw the rotated source into a rotated-size canvas, then crop+scale into
    // the final canvas. Two steps keep the crop math in rotated space simple.
    const rotatedCanvas = createCanvas(geometry.rotated.width, geometry.rotated.height)
    const rctx = rotatedCanvas.getContext('2d')
    if (!rctx) throw new Error('no_2d_context')
    rctx.save()
    switch (turns) {
      case 1:
        rctx.translate(geometry.rotated.width, 0)
        rctx.rotate(Math.PI / 2)
        break
      case 2:
        rctx.translate(geometry.rotated.width, geometry.rotated.height)
        rctx.rotate(Math.PI)
        break
      case 3:
        rctx.translate(0, geometry.rotated.height)
        rctx.rotate(-Math.PI / 2)
        break
      default:
        break
    }
    rctx.drawImage(bitmap, 0, 0)
    rctx.restore()
    throwIfAborted(signal)
    onProgress?.(0.7)

    const outCanvas = createCanvas(geometry.output.width, geometry.output.height)
    const octx = outCanvas.getContext('2d')
    if (!octx) throw new Error('no_2d_context')
    if ('imageSmoothingQuality' in octx) {
      octx.imageSmoothingEnabled = true
      octx.imageSmoothingQuality = 'high'
    }
    octx.drawImage(
      rotatedCanvas as unknown as CanvasImageSource,
      geometry.crop.x,
      geometry.crop.y,
      geometry.crop.width,
      geometry.crop.height,
      0,
      0,
      geometry.output.width,
      geometry.output.height,
    )
    throwIfAborted(signal)
    onProgress?.(0.85)

    let blob = await canvasToBlob(outCanvas, options.output, options.quality)
    // If the engine cannot encode WebP it silently falls back to PNG; force a
    // JPEG in that case so the output type is always one we claim to support.
    let mimeType: ReceiptOutputMimeType = options.output
    if (blob.type !== options.output) {
      if (blob.type === 'image/jpeg' || blob.type === 'image/webp') {
        mimeType = blob.type
      } else {
        blob = await canvasToBlob(outCanvas, 'image/jpeg', options.quality)
        mimeType = 'image/jpeg'
      }
    }
    throwIfAborted(signal)
    onProgress?.(0.95)

    const sha256 = await sha256Hex(await blob.arrayBuffer())
    onProgress?.(1)
    return {
      processedBlob: blob,
      sha256,
      mimeType,
      width: geometry.output.width,
      height: geometry.output.height,
      byteSize: blob.size,
    }
  } finally {
    bitmap.close()
  }
}
