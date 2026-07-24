import type { NormalizedRect } from './types'

/**
 * Pure geometry for the receipt pipeline — no browser APIs, so it is unit-tested
 * directly. The heavy pixel work (decode/encode) lives in imageProcessing.ts and
 * is exercised end-to-end in a real browser via Playwright.
 */

export interface Size {
  width: number
  height: number
}

export interface PixelRect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * Fits a size within `maxSide` on its longest edge, NEVER upscaling. Preserves
 * aspect ratio and returns integer pixels (each side at least 1).
 */
export function computeScaledSize(width: number, height: number, maxSide: number): Size {
  const longest = Math.max(width, height)
  if (longest <= 0 || maxSide <= 0) return { width: Math.max(1, width), height: Math.max(1, height) }
  // Only ever shrink.
  const scale = Math.min(1, maxSide / longest)
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/** Swaps width/height for an odd number of quarter turns. */
export function rotatedSize(width: number, height: number, quarterTurns: number): Size {
  return quarterTurns % 2 === 0 ? { width, height } : { width: height, height: width }
}

/** Normalizes a quarter-turn count into 0..3. */
export function normalizeQuarterTurns(turns: number): 0 | 1 | 2 | 3 {
  return (((turns % 4) + 4) % 4) as 0 | 1 | 2 | 3
}

/** Clamps a normalized rectangle into the unit square with a minimum extent. */
export function clampNormalizedRect(rect: NormalizedRect, minExtent = 0.05): NormalizedRect {
  const width = Math.min(1, Math.max(minExtent, rect.width))
  const height = Math.min(1, Math.max(minExtent, rect.height))
  const x = Math.min(1 - width, Math.max(0, rect.x))
  const y = Math.min(1 - height, Math.max(0, rect.y))
  return { x, y, width, height }
}

/**
 * Converts a normalized crop rectangle to integer pixels within a given size,
 * clamped to the bounds (each side at least 1px). Returns the full frame when no
 * crop is supplied.
 */
export function denormalizeCrop(size: Size, crop?: NormalizedRect): PixelRect {
  if (!crop) return { x: 0, y: 0, width: size.width, height: size.height }
  const c = clampNormalizedRect(crop)
  const x = Math.round(c.x * size.width)
  const y = Math.round(c.y * size.height)
  const width = Math.max(1, Math.min(size.width - x, Math.round(c.width * size.width)))
  const height = Math.max(1, Math.min(size.height - y, Math.round(c.height * size.height)))
  return { x, y, width, height }
}

export type CropCorner = 'nw' | 'ne' | 'se' | 'sw'

/** Moves a normalized rectangle by a normalized delta, keeping it in bounds. */
export function moveNormalizedRect(rect: NormalizedRect, dx: number, dy: number): NormalizedRect {
  return clampNormalizedRect({ ...rect, x: rect.x + dx, y: rect.y + dy })
}

/**
 * Resizes a normalized rectangle by dragging one corner by a normalized delta,
 * keeping the opposite corner fixed and clamping to a minimum extent/bounds.
 */
export function resizeNormalizedRectCorner(
  rect: NormalizedRect,
  corner: CropCorner,
  dx: number,
  dy: number,
  minExtent = 0.05,
): NormalizedRect {
  let left = rect.x
  let top = rect.y
  let right = rect.x + rect.width
  let bottom = rect.y + rect.height

  if (corner === 'nw' || corner === 'sw') left = Math.min(right - minExtent, Math.max(0, left + dx))
  if (corner === 'ne' || corner === 'se') right = Math.max(left + minExtent, Math.min(1, right + dx))
  if (corner === 'nw' || corner === 'ne') top = Math.min(bottom - minExtent, Math.max(0, top + dy))
  if (corner === 'sw' || corner === 'se') bottom = Math.max(top + minExtent, Math.min(1, bottom + dy))

  return { x: left, y: top, width: right - left, height: bottom - top }
}

/**
 * Full output geometry for a run: apply rotation to the source, apply the crop
 * (in rotated space), then downscale (no upscale) so the longest side ≤ maxSide.
 * Returns the rotated-source size, the crop rect within it, and the final size.
 */
export function computeOutputGeometry(
  source: Size,
  quarterTurns: number,
  maxSide: number,
  crop?: NormalizedRect,
): { rotated: Size; crop: PixelRect; output: Size } {
  const turns = normalizeQuarterTurns(quarterTurns)
  const rotated = rotatedSize(source.width, source.height, turns)
  const cropPx = denormalizeCrop(rotated, crop)
  const output = computeScaledSize(cropPx.width, cropPx.height, maxSide)
  return { rotated, crop: cropPx, output }
}
