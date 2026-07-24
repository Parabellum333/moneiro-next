import { useEffect, useRef, useState } from 'react'
import type { NormalizedRect } from '../types'
import type { CropCorner } from '../imageMath'
import { normalizeQuarterTurns, rotatedSize } from '../imageMath'
import type { LoadedSource } from '../useReceiptImage'
import { CropOverlay } from './CropOverlay'

/**
 * On-device preview. Before processing it draws the decoded source into a canvas
 * with the current manual rotation applied (EXIF orientation is already baked in
 * by the decoder); once processed it shows the final image. The crop overlay is
 * hosted here so its coordinates map 1:1 to the rendered frame. Nothing is
 * uploaded and no embedded text is rendered.
 */

interface Props {
  source: LoadedSource
  rotationQuarterTurns: number
  crop: NormalizedRect | null
  cropMode: boolean
  onCropChange: (rect: NormalizedRect) => void
  previewLabel: string
  cropLabel: string
  cornerLabel: (corner: CropCorner) => string
  /** When set (ready state), the processed image is shown instead of the canvas. */
  processedUrl?: string
}

export function ReceiptPreview({
  source,
  rotationQuarterTurns,
  crop,
  cropMode,
  onCropChange,
  previewLabel,
  cropLabel,
  cornerLabel,
  processedUrl,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null)

  // Decode once per source, entirely on-device.
  useEffect(() => {
    if (typeof createImageBitmap !== 'function') return
    let cancelled = false
    let decoded: ImageBitmap | null = null
    createImageBitmap(new Blob([source.buffer]), { imageOrientation: 'from-image' })
      .then((b) => {
        if (cancelled) {
          b.close()
          return
        }
        decoded = b
        setBitmap(b)
      })
      .catch(() => {})
    return () => {
      cancelled = true
      decoded?.close()
      setBitmap(null)
    }
  }, [source.buffer])

  // Redraw with the current rotation.
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !bitmap) return
    const turns = normalizeQuarterTurns(rotationQuarterTurns)
    const rotated = rotatedSize(bitmap.width, bitmap.height, turns)
    canvas.width = rotated.width
    canvas.height = rotated.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.save()
    switch (turns) {
      case 1:
        ctx.translate(rotated.width, 0)
        ctx.rotate(Math.PI / 2)
        break
      case 2:
        ctx.translate(rotated.width, rotated.height)
        ctx.rotate(Math.PI)
        break
      case 3:
        ctx.translate(0, rotated.height)
        ctx.rotate(-Math.PI / 2)
        break
      default:
        break
    }
    ctx.drawImage(bitmap, 0, 0)
    ctx.restore()
  }, [bitmap, rotationQuarterTurns])

  const turns = normalizeQuarterTurns(rotationQuarterTurns)
  const rotated = rotatedSize(source.width, source.height, turns)
  const aspectRatio = `${rotated.width} / ${rotated.height}`

  return (
    <div className="flex justify-center">
      <div
        className="relative w-full max-w-full overflow-hidden rounded-lg bg-surface-muted"
        style={{ aspectRatio, maxHeight: '52vh' }}
      >
        {processedUrl ? (
          <img src={processedUrl} alt={previewLabel} className="h-full w-full object-contain" />
        ) : (
          <canvas ref={canvasRef} aria-label={previewLabel} role="img" className="h-full w-full object-contain" />
        )}
        {cropMode && crop && !processedUrl && (
          <CropOverlay rect={crop} onChange={onCropChange} label={cropLabel} cornerLabel={cornerLabel} />
        )}
      </div>
    </div>
  )
}
