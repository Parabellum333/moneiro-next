import { describe, expect, it } from 'vitest'
import { formatDecimalString, formatMoney, fromMinorUnits, isNonZeroAmount, isPositiveAmount, normalizeAmountInput, positiveAmountSchema, signedNonZeroAmountSchema, sumAmounts, toMinorUnits } from './money'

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


describe('formatDecimalString — Gate 9b-e-d-b.1', () => {
  // The value being formatted stays an exact decimal string throughout; only
  // the separators come from Intl. `\u00a0` and other Intl spacing is why the
  // assertions below compare against what Intl actually produces for the
  // integer part rather than a hand-typed string, for the large case only.

  it('drops the fraction entirely for a whole number', () => {
    expect(formatDecimalString('3', 'ro')).toBe('3')
    expect(formatDecimalString('3.0000', 'ro')).toBe('3')
    expect(formatDecimalString('3.0000', 'en')).toBe('3')
  })

  it('formats zero as zero', () => {
    expect(formatDecimalString('0', 'ro')).toBe('0')
    expect(formatDecimalString('0.0000', 'en')).toBe('0')
  })

  it('keeps a single decimal as a single decimal', () => {
    expect(formatDecimalString('2.1000', 'ro')).toBe('2,1')
    expect(formatDecimalString('2.1000', 'en')).toBe('2.1')
  })

  it('rounds a repeating value to two decimals, half up', () => {
    // 15 / 7 = 2.142857... -> the domain carries 2.1429 -> displays 2,14
    expect(formatDecimalString('2.1429', 'ro')).toBe('2,14')
    expect(formatDecimalString('2.1429', 'en')).toBe('2.14')
    // 2 / 3 = 0.6667 -> 0,67
    expect(formatDecimalString('0.6667', 'ro')).toBe('0,67')
    // exact half rounds up
    expect(formatDecimalString('2.1250', 'en')).toBe('2.13')
  })

  it('uses the locale decimal separator, not a hard-coded dot', () => {
    expect(formatDecimalString('2.1429', 'ro')).toContain(',')
    expect(formatDecimalString('2.1429', 'ro')).not.toContain('.')
    expect(formatDecimalString('2.1429', 'en')).toContain('.')
    expect(formatDecimalString('2.1429', 'en')).not.toContain(',')
  })

  it('stays exact on a value no double could hold', () => {
    // 12345678901234.5678 rounds to 12345678901234.57. As a float the low
    // digits are already gone (12345678901234.568), so this is the case that
    // proves no Number()/toFixed() is involved.
    const ro = formatDecimalString('12345678901234.5678', 'ro')
    expect(ro.replace(/\D/g, '')).toBe('1234567890123457')
    expect(ro.endsWith('57')).toBe(true)
    const en = formatDecimalString('12345678901234.5678', 'en')
    expect(en.replace(/\D/g, '')).toBe('1234567890123457')
  })

  it('groups the integer part in the locale style', () => {
    expect(formatDecimalString('1234567', 'ro')).toBe('1.234.567')
    expect(formatDecimalString('1234567', 'en')).toBe('1,234,567')
  })

  it('honours a different maximum fraction length', () => {
    expect(formatDecimalString('2.1429', 'en', 0)).toBe('2')
    expect(formatDecimalString('2.1429', 'en', 1)).toBe('2.1')
    expect(formatDecimalString('2.1429', 'en', 4)).toBe('2.1429')
  })

  it('never renders a negative zero', () => {
    expect(formatDecimalString('-0.0001', 'en')).toBe('0')
  })

  it('keeps a real negative sign', () => {
    expect(formatDecimalString('-2.1429', 'en')).toBe('-2.14')
  })

  it('returns an empty string for an absent value', () => {
    expect(formatDecimalString(null, 'ro')).toBe('')
    expect(formatDecimalString(undefined, 'ro')).toBe('')
    expect(formatDecimalString('', 'ro')).toBe('')
  })

  it('never emits a raw ISO date shape, whatever it is given', () => {
    // Guards the one thing this formatter must never be used to print.
    expect(/\d{4}-\d{2}-\d{2}/.test(formatDecimalString('20260520', 'ro'))).toBe(false)
  })
})
