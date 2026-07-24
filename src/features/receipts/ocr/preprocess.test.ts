import { describe, expect, it } from 'vitest'
import { ocrFilterPixels } from './preprocess'

describe('ocrFilterPixels', () => {
  it('grayscales, binarizes and preserves alpha', () => {
    // white, black, red, blue — each RGBA.
    const data = new Uint8ClampedArray([255, 255, 255, 255, 0, 0, 0, 200, 255, 0, 0, 255, 0, 0, 255, 128])
    ocrFilterPixels(data, { contrast: 60, binarize: true, threshold: 160 })

    // Binarized to pure black/white; R=G=B for every pixel.
    for (let i = 0; i < data.length; i += 4) {
      expect(data[i]).toBe(data[i + 1])
      expect(data[i + 1]).toBe(data[i + 2])
      expect(data[i] === 0 || data[i] === 255).toBe(true)
    }
    // White stays white, black stays black; alpha untouched.
    expect(data[0]).toBe(255)
    expect(data[3]).toBe(255)
    expect(data[4]).toBe(0)
    expect(data[7]).toBe(200)
    expect(data[15]).toBe(128)
  })

  it('grayscales without binarizing when disabled', () => {
    const data = new Uint8ClampedArray([200, 100, 50, 255])
    ocrFilterPixels(data, { contrast: 0, binarize: false, threshold: 128 })
    expect(data[0]).toBe(data[1])
    expect(data[1]).toBe(data[2])
    expect(data[0]).toBeGreaterThan(0)
    expect(data[0]).toBeLessThan(255)
  })
})
