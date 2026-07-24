import { describe, expect, it } from 'vitest'
import { normalizeDigits } from './digits'
import { parseMoneyToken } from './money'
import { findDates } from './dates'
import { findCurrencies } from './currency'

describe('normalizeDigits', () => {
  it('converts Arabic-Indic and Devanagari digits to ASCII', () => {
    expect(normalizeDigits('١٢٣')).toBe('123') // Arabic-Indic
    expect(normalizeDigits('۱۲۳')).toBe('123') // Persian
    expect(normalizeDigits('१२३')).toBe('123') // Devanagari
    expect(normalizeDigits('abc 12')).toBe('abc 12')
  })
})

describe('parseMoneyToken — locale-aware, string-based', () => {
  it('parses dot and comma decimals', () => {
    expect(parseMoneyToken('12.50', '.')).toBe('12.50')
    expect(parseMoneyToken('12,50', ',')).toBe('12.50')
  })

  it('parses thousands separators in both conventions', () => {
    expect(parseMoneyToken('1.234,56', ',')).toBe('1234.56')
    expect(parseMoneyToken('1,234.56', '.')).toBe('1234.56')
    expect(parseMoneyToken('1 234,56', ',')).toBe('1234.56')
    expect(parseMoneyToken('1 234 567,89', ',')).toBe('1234567.89')
  })

  it('uses the locale hint to resolve a single ambiguous separator', () => {
    expect(parseMoneyToken('1.234', ',')).toBe('1234') // ro: dot = thousands
    expect(parseMoneyToken('1,234', '.')).toBe('1234') // en: comma = thousands
    expect(parseMoneyToken('12,345', '.')).toBe('12345')
  })

  it('parses Arabic-Indic digit amounts', () => {
    expect(parseMoneyToken('١٢,٥٠', ',')).toBe('12.50')
  })

  it('keeps a leading sign for discounts', () => {
    expect(parseMoneyToken('-5.00', '.')).toBe('-5.00')
  })

  it('rejects non-money and over-long tokens', () => {
    expect(parseMoneyToken('abc', '.')).toBeNull()
    expect(parseMoneyToken('1234567890123456', '.')).toBeNull() // 16 int digits
  })
})

describe('findDates — clear vs ambiguous', () => {
  it('resolves a date when a component forces the order', () => {
    const [d] = findDates('Data 24/07/2026 12:30')
    expect(d!.iso).toBe('2026-07-24')
    expect(d!.ambiguous).toBe(false)
    expect(d!.time).toBe('12:30')
  })

  it('resolves ISO year-first dates', () => {
    const [d] = findDates('2026-02-05')
    expect(d!.iso).toBe('2026-02-05')
    expect(d!.ambiguous).toBe(false)
  })

  it('flags dd/mm vs mm/dd as ambiguous', () => {
    const [d] = findDates('03/04/2026')
    expect(d!.ambiguous).toBe(true)
    expect(d!.iso).toBeUndefined()
  })
})

describe('findCurrencies — clear vs ambiguous', () => {
  it('resolves ISO codes and unique symbols', () => {
    expect(findCurrencies('TOTAL 12.50 RON')[0]!.candidates).toEqual(['RON'])
    expect(findCurrencies('12,50 €')[0]!.candidates).toEqual(['EUR'])
    expect(findCurrencies('12,50 lei')[0]!.candidates).toEqual(['RON'])
  })

  it('produces variants for ambiguous symbols', () => {
    const dollar = findCurrencies('$12.50')[0]!
    expect(dollar.ambiguous).toBe(true)
    expect(dollar.candidates).toContain('USD')
    expect(dollar.candidates).toContain('CAD')

    const kr = findCurrencies('120 kr')[0]!
    expect(kr.ambiguous).toBe(true)
    expect(kr.candidates).toEqual(['SEK', 'NOK', 'DKK'])
  })
})
