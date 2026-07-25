import { useRef } from 'react'
import type { NormalizedRect } from '../types'
import type { CropCorner } from '../imageMath'
import { moveNormalizedRect, resizeNormalizedRectCorner } from '../imageMath'

/**
 * A rectangular crop selection over the preview. Works with pointer (drag the
 * body to move, drag a corner to resize) AND keyboard (focus a corner, use the
 * arrow keys). All geometry is normalized [0,1]; the pure math is unit-tested in
 * imageMath. No file text/metadata is ever rendered here.
 */

interface Props {
  rect: NormalizedRect
  onChange: (rect: NormalizedRect) => void
  label: string
  cornerLabel: (corner: CropCorner) => string
}

const CORNERS: { corner: CropCorner; style: React.CSSProperties; cursor: string }[] = [
  { corner: 'nw', style: { left: 0, top: 0 }, cursor: 'nwse-resize' },
  { corner: 'ne', style: { right: 0, top: 0 }, cursor: 'nesw-resize' },
  { corner: 'se', style: { right: 0, bottom: 0 }, cursor: 'nwse-resize' },
  { corner: 'sw', style: { left: 0, bottom: 0 }, cursor: 'nesw-resize' },
]

const KEY_STEP = 0.02

export function CropOverlay({ rect, onChange, label, cornerLabel }: Props) {
  const containerRef = useRef<HTMLDivElement>(null)

  const normDelta = (dxPx: number, dyPx: number) => {
    const box = containerRef.current?.getBoundingClientRect()
    if (!box || box.width === 0 || box.height === 0) return { dx: 0, dy: 0 }
    return { dx: dxPx / box.width, dy: dyPx / box.height }
  }

  const dragBody = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    e.preventDefault()
    const startX = e.clientX
    const startY = e.clientY
    const startRect = rect
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => {
      const { dx, dy } = normDelta(ev.clientX - startX, ev.clientY - startY)
      onChange(moveNormalizedRect(startRect, dx, dy))
    }
    const up = () => {
      el.releasePointerCapture(e.pointerId)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }

  const dragCorner = (corner: CropCorner) => (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startY = e.clientY
    const startRect = rect
    const el = e.currentTarget as HTMLElement
    el.setPointerCapture(e.pointerId)
    const move = (ev: PointerEvent) => {
      const { dx, dy } = normDelta(ev.clientX - startX, ev.clientY - startY)
      onChange(resizeNormalizedRectCorner(startRect, corner, dx, dy))
    }
    const up = () => {
      el.releasePointerCapture(e.pointerId)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
  }

  const keyCorner = (corner: CropCorner) => (e: React.KeyboardEvent) => {
    const map: Record<string, [number, number]> = {
      ArrowLeft: [-KEY_STEP, 0],
      ArrowRight: [KEY_STEP, 0],
      ArrowUp: [0, -KEY_STEP],
      ArrowDown: [0, KEY_STEP],
    }
    const delta = map[e.key]
    if (!delta) return
    e.preventDefault()
    onChange(resizeNormalizedRectCorner(rect, corner, delta[0], delta[1]))
  }

  return (
    <div ref={containerRef} className="absolute inset-0" aria-label={label} role="group">
      {/* Dim the area outside the selection (four masks). */}
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute inset-x-0 top-0 bg-ink/50" style={{ height: `${rect.y * 100}%` }} />
        <div className="absolute inset-x-0 bottom-0 bg-ink/50" style={{ height: `${(1 - rect.y - rect.height) * 100}%` }} />
        <div
          className="absolute bg-ink/50"
          style={{ top: `${rect.y * 100}%`, height: `${rect.height * 100}%`, left: 0, width: `${rect.x * 100}%` }}
        />
        <div
          className="absolute bg-ink/50"
          style={{ top: `${rect.y * 100}%`, height: `${rect.height * 100}%`, right: 0, width: `${(1 - rect.x - rect.width) * 100}%` }}
        />
      </div>

      {/* The selection rectangle. */}
      <div
        onPointerDown={dragBody}
        className="absolute cursor-move touch-none border-2 border-surface shadow-[0_0_0_1px_rgba(0,0,0,0.4)]"
        style={{
          left: `${rect.x * 100}%`,
          top: `${rect.y * 100}%`,
          width: `${rect.width * 100}%`,
          height: `${rect.height * 100}%`,
        }}
      >
        {CORNERS.map(({ corner, style, cursor }) => (
          <button
            key={corner}
            type="button"
            aria-label={cornerLabel(corner)}
            onPointerDown={dragCorner(corner)}
            onKeyDown={keyCorner(corner)}
            className="absolute h-11 w-11 touch-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            style={{ ...style, cursor, transform: 'translate(-50%, -50%)', margin: '0' }}
          >
            {/* Centring idiom (`left-1/2 -translate-x-1/2`), not a direction —
                the crop handle sits on a pixel position, not on a text edge. */}
            <span className="absolute left-1/2 top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-primary" />
          </button>
        ))}
      </div>
    </div>
  )
}
