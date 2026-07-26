import { describe, expect, it } from 'vitest'
import {
  formatMoney,
  fromMinorUnits,
  isNonZeroAmount,
  isPositiveAmount,
  normalizeAmountInput,
  positiveAmountSchema,
  signedNonZeroAmountSchema,
  sumAmounts,
  toMinorUnits,
} from './money'

describe('money helpers', () => {
  it('validates positive decimal amounts', () => {
    expect(isPositiveAmount('10')).toBe(true)
    expect(isPositiveAmount('0.01')).toBe(true)
    expect(isPositiveAmount('1234.5678')).toBe(true)
    expect(isPositiveAmount('0')).toBe(false)
    expect(isPositiveAmount('0.00')).toBe(false)
    expect(isPositiveAmount('-5')).toBe(false)
    expect(isPositiveAmount('abc')).toBe(false)
    expect(isPositiveAmount('1.234567')).toBe(false) // > 4 decimals
  })

  it('normalizes comma decimals and spaces', () => {
    expect(normalizeAmountInput(' 1 234,50 ')).toBe('1234.50')
  })

  it('sums money exactly without floating-point drift', () => {
    // 0.1 + 0.2 is the classic float trap; BigInt keeps it exact.
    expect(sumAmounts(['0.1', '0.2'])).toBe('0.3000')
    expect(sumAmounts(['1000000000000.55', '0.45'])).toBe('1000000000001.0000')
    expect(sumAmounts(['10', '-3.5'])).toBe('6.5000')
    expect(sumAmounts([])).toBe('0.0000')
  })

  it('zod schema rejects invalid and accepts valid amounts', () => {
    expect(positiveAmountSchema.safeParse('12,50').success).toBe(true)
    expect(positiveAmountSchema.safeParse('0').success).toBe(false)
  })

  it('validates signed nonzero decimal amounts (adjustments only)', () => {
    expect(isNonZeroAmount('-15')).toBe(true)
    expect(isNonZeroAmount('15')).toBe(true)
    expect(isNonZeroAmount('-0.01')).toBe(true)
    expect(isNonZeroAmount('-1234.5678')).toBe(true)
    expect(isNonZeroAmount('0')).toBe(false)
    expect(isNonZeroAmount('0.00')).toBe(false)
    expect(isNonZeroAmount('-0')).toBe(false)
    expect(isNonZeroAmount('abc')).toBe(false)
    expect(isNonZeroAmount('-1.234567')).toBe(false) // > 4 decimals
  })

  it('signed schema accepts a negative correction and rejects zero', () => {
    expect(signedNonZeroAmountSchema.safeParse('-22,50').success).toBe(true)
    expect(signedNonZeroAmountSchema.safeParse('-22.50').data).toBe('-22.50')
    expect(signedNonZeroAmountSchema.safeParse('0').success).toBe(false)
  })

  it('round-trips through integer minor units exactly (BigInt, no float)', () => {
    for (const v of ['0.0000', '1234.5678', '999999999999.9999', '0.0001']) {
      expect(fromMinorUnits(toMinorUnits(v))).toBe(v)
    }
    expect(toMinorUnits('1.5')).toBe(15000n)
    expect(fromMinorUnits(-15000n)).toBe('-1.5000')
  })

  it('formats money for a currency/locale', () => {
    const ron = formatMoney('1234.5', 'RON', 'ro')
    expect(ron).toContain('1.234')
    const usd = formatMoney('1234.5', 'USD', 'en')
    expect(usd).toContain('$')
  })
})
