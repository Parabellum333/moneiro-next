import { describe, expect, it } from 'vitest'
import { balanceDelta, canonicalAmount, describeSign, lineFingerprint } from './normalize'

describe('balanceDelta', () => {
  it('is the sign-corrected amount, canonicalized', () => {
    expect(balanceDelta('10.50')).toBe('10.5')
    expect(balanceDelta('-0.00')).toBe('0')
  })
})

describe('describeSign', () => {
  it('asset: positive is money in', () => {
    expect(describeSign('100', 'asset')).toEqual({ direction: 'in' })
  })
  it('asset: negative is money out', () => {
    expect(describeSign('-100', 'asset')).toEqual({ direction: 'out' })
  })
  it('liability: positive reduces debt (payment, never income)', () => {
    expect(describeSign('100', 'liability')).toEqual({ direction: 'in', debtEffect: 'decrease' })
  })
  it('liability: negative grows debt (a charge)', () => {
    expect(describeSign('-100', 'liability')).toEqual({ direction: 'out', debtEffect: 'increase' })
  })
  it('zero has no direction', () => {
    expect(describeSign('0', 'asset')).toEqual({ direction: 'zero' })
  })
})

describe('lineFingerprint', () => {
  const base = { externalId: null, bookingDate: '2026-07-23', amount: '10.50', description: 'Coffee Shop' }

  it('prefers the external id when present', () => {
    expect(lineFingerprint({ ...base, externalId: 'FIT-99' })).toBe('ext:fit-99')
  })
  it('falls back to date|amount|description', () => {
    expect(lineFingerprint(base)).toBe('dat:2026-07-23|10.5|coffee shop')
  })
  it('is stable across amount formatting (10.50 vs 10.5)', () => {
    expect(lineFingerprint({ ...base, amount: '10.5' })).toBe(lineFingerprint({ ...base, amount: '10.50' }))
  })
  it('normalizes description whitespace and case', () => {
    expect(lineFingerprint({ ...base, description: '  COFFEE   shop ' })).toBe('dat:2026-07-23|10.5|coffee shop')
  })
})

describe('canonicalAmount', () => {
  it('trims trailing zeros and leading zeros', () => {
    expect(canonicalAmount('007.500')).toBe('7.5')
    expect(canonicalAmount('-0.0')).toBe('0')
  })
})
