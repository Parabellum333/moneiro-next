import { describe, expect, it } from 'vitest'
import { absStr, summarizeAllocations } from './allocationMath'

const row = (transactionId: string, amount: string, effect: string) => ({ transactionId, amount, effect })

describe('summarizeAllocations', () => {
  it('exact 60 + 40 = 100 is complete and valid', () => {
    const s = summarizeAllocations('100', [row('a', '60', '60'), row('b', '40', '40')])
    expect(s.lineAbs).toBe('100.0000')
    expect(s.allocatedTotal).toBe('100.0000')
    expect(s.remaining).toBe('0.0000')
    expect(s.isComplete).toBe(true)
    expect(s.isOverAllocated).toBe(false)
    expect(s.valid).toBe(true)
  })

  it('partial 60 of 100 is valid but not complete', () => {
    const s = summarizeAllocations('100', [row('a', '60', '60')])
    expect(s.remaining).toBe('40.0000')
    expect(s.isComplete).toBe(false)
    expect(s.isOverAllocated).toBe(false)
    expect(s.valid).toBe(true)
  })

  it('over-allocation 60 + 50 > 100 is invalid', () => {
    const s = summarizeAllocations('100', [row('a', '60', '60'), row('b', '50', '80')])
    expect(s.isOverAllocated).toBe(true)
    expect(s.overAllocatedBy).toBe('10.0000')
    expect(s.valid).toBe(false)
  })

  it('flags a per-transaction over-allocation beyond the effect', () => {
    const s = summarizeAllocations('100', [row('a', '80', '60')])
    expect(s.perTxOver).toEqual(['a'])
    expect(s.valid).toBe(false)
  })

  it('rejects a non-positive amount on a present row', () => {
    const s = summarizeAllocations('100', [row('a', '0', '60')])
    expect(s.valid).toBe(false)
  })

  it('uses the absolute line delta (a debit line of -100 allocates 100)', () => {
    const s = summarizeAllocations('-100', [row('a', '100', '-100')])
    expect(s.lineAbs).toBe('100.0000')
    expect(s.isComplete).toBe(true)
    expect(s.valid).toBe(true)
  })

  it('is exact with decimals (33.33 + 66.67 = 100)', () => {
    const s = summarizeAllocations('100', [row('a', '33.33', '33.33'), row('b', '66.67', '66.67')])
    expect(s.allocatedTotal).toBe('100.0000')
    expect(s.isComplete).toBe(true)
  })

  it('empty set is valid (clears the line)', () => {
    const s = summarizeAllocations('100', [])
    expect(s.allocatedTotal).toBe('0.0000')
    expect(s.valid).toBe(true)
  })
})

describe('absStr', () => {
  it('returns the magnitude', () => {
    expect(absStr('-12.5')).toBe('12.5000')
    expect(absStr('12.5')).toBe('12.5000')
  })
})
