import { describe, expect, it } from 'vitest'
import { decodeStatementText, sha256Hex } from './fileHash'

describe('sha256Hex', () => {
  it('computes the known digest of "abc"', async () => {
    const bytes = new TextEncoder().encode('abc')
    expect(await sha256Hex(bytes)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
  })
  it('is stable for identical content (dedup by hash)', async () => {
    const a = new TextEncoder().encode('statement-content')
    const b = new TextEncoder().encode('statement-content')
    expect(await sha256Hex(a)).toBe(await sha256Hex(b))
  })
})

describe('decodeStatementText', () => {
  it('decodes UTF-8', () => {
    const bytes = new TextEncoder().encode('café,10')
    expect(decodeStatementText(bytes)).toBe('café,10')
  })
  it('decodes UTF-16LE by BOM', () => {
    const bytes = new Uint8Array([0xff, 0xfe, 0x41, 0x00, 0x42, 0x00]) // "AB"
    expect(decodeStatementText(bytes)).toBe('AB')
  })
  it('decodes UTF-16BE by BOM', () => {
    const bytes = new Uint8Array([0xfe, 0xff, 0x00, 0x41, 0x00, 0x42]) // "AB"
    expect(decodeStatementText(bytes)).toBe('AB')
  })
})
