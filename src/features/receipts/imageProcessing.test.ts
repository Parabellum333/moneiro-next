import { describe, expect, it } from 'vitest'
import { sha256Hex } from './imageProcessing'

/**
 * The hash used for future dedup must be a stable, standard SHA-256 (the canvas
 * pipeline itself runs in a real browser and is covered by Playwright).
 */
describe('sha256Hex', () => {
  it('matches the known SHA-256 vector for "abc"', async () => {
    const hex = await sha256Hex(new TextEncoder().encode('abc'))
    expect(hex).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })

  it('matches the known SHA-256 vector for the empty input', async () => {
    const hex = await sha256Hex(new Uint8Array(0))
    expect(hex).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  })

  it('is stable and deterministic for identical bytes', async () => {
    const data = new Uint8Array([1, 2, 3, 4, 5, 250, 128, 0])
    const a = await sha256Hex(data)
    const b = await sha256Hex(data.slice())
    expect(a).toBe(b)
    expect(a).toMatch(/^[0-9a-f]{64}$/)
  })
})
