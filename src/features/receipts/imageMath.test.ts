import { describe, expect, it } from 'vitest'
import {
  clampNormalizedRect,
  computeOutputGeometry,
  computeScaledSize,
  denormalizeCrop,
  moveNormalizedRect,
  normalizeQuarterTurns,
  resizeNormalizedRectCorner,
  rotatedSize,
} from './imageMath'

describe('computeScaledSize — downscale only, no upscale', () => {
  it('shrinks the longest side to maxSide, preserving aspect', () => {
    expect(computeScaledSize(4000, 3000, 2400)).toEqual({ width: 2400, height: 1800 })
    expect(computeScaledSize(3000, 4000, 2400)).toEqual({ width: 1800, height: 2400 })
  })

  it('never upscales a smaller image', () => {
    expect(computeScaledSize(800, 600, 2400)).toEqual({ width: 800, height: 600 })
  })

  it('keeps each side at least 1px', () => {
    const s = computeScaledSize(1, 10000, 10)
    expect(s.width).toBeGreaterThanOrEqual(1)
    expect(s.height).toBe(10)
  })
})

describe('rotatedSize / normalizeQuarterTurns', () => {
  it('swaps dimensions for odd quarter turns', () => {
    expect(rotatedSize(300, 200, 0)).toEqual({ width: 300, height: 200 })
    expect(rotatedSize(300, 200, 1)).toEqual({ width: 200, height: 300 })
    expect(rotatedSize(300, 200, 2)).toEqual({ width: 300, height: 200 })
    expect(rotatedSize(300, 200, 3)).toEqual({ width: 200, height: 300 })
  })

  it('normalizes arbitrary turn counts into 0..3', () => {
    expect(normalizeQuarterTurns(4)).toBe(0)
    expect(normalizeQuarterTurns(5)).toBe(1)
    expect(normalizeQuarterTurns(-1)).toBe(3)
  })
})

describe('crop geometry', () => {
  it('clamps a normalized rect into the unit square', () => {
    const r = clampNormalizedRect({ x: -0.2, y: 0.9, width: 1.5, height: 0.5 })
    expect(r.x).toBeGreaterThanOrEqual(0)
    expect(r.y).toBeGreaterThanOrEqual(0)
    expect(r.x + r.width).toBeLessThanOrEqual(1.0001)
    expect(r.y + r.height).toBeLessThanOrEqual(1.0001)
  })

  it('denormalizes a crop to integer pixels within bounds', () => {
    const px = denormalizeCrop({ width: 1000, height: 500 }, { x: 0.1, y: 0.2, width: 0.5, height: 0.5 })
    expect(px).toEqual({ x: 100, y: 100, width: 500, height: 250 })
  })

  it('returns the full frame when no crop is given', () => {
    expect(denormalizeCrop({ width: 640, height: 480 })).toEqual({ x: 0, y: 0, width: 640, height: 480 })
  })

  it('moves and resizes normalized rects while staying in bounds', () => {
    const moved = moveNormalizedRect({ x: 0.4, y: 0.4, width: 0.3, height: 0.3 }, 0.5, 0.5)
    expect(moved.x + moved.width).toBeLessThanOrEqual(1.0001)
    expect(moved.y + moved.height).toBeLessThanOrEqual(1.0001)

    const resized = resizeNormalizedRectCorner({ x: 0.2, y: 0.2, width: 0.6, height: 0.6 }, 'se', -0.3, -0.3)
    expect(resized.width).toBeCloseTo(0.3)
    expect(resized.height).toBeCloseTo(0.3)
    // The opposite (nw) corner stays fixed.
    expect(resized.x).toBeCloseTo(0.2)
    expect(resized.y).toBeCloseTo(0.2)
  })

  it('enforces a minimum extent when resizing', () => {
    const tiny = resizeNormalizedRectCorner({ x: 0.2, y: 0.2, width: 0.6, height: 0.6 }, 'se', -1, -1)
    // ~0.05 (float subtraction), never smaller.
    expect(tiny.width).toBeCloseTo(0.05, 4)
    expect(tiny.height).toBeCloseTo(0.05, 4)
  })
})

describe('computeOutputGeometry — full run', () => {
  it('rotates, crops (in rotated space) then downscales without upscaling', () => {
    const g = computeOutputGeometry({ width: 4000, height: 3000 }, 1, 2400, { x: 0, y: 0, width: 0.5, height: 1 })
    // Rotated 90° → 3000×4000; crop left half → 1500×4000; downscale to maxSide 2400.
    expect(g.rotated).toEqual({ width: 3000, height: 4000 })
    expect(g.crop).toEqual({ x: 0, y: 0, width: 1500, height: 4000 })
    expect(g.output).toEqual({ width: 900, height: 2400 })
  })
})
