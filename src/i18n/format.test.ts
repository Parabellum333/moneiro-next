import { describe, expect, it } from 'vitest'
import { formatCurrency, formatDate, formatDateTime, formatDuration, formatList, formatNumber, formatPercent, formatRelativeTime } from './format'

// Intl output uses locale-specific spaces/symbols; normalise whitespace and
// count decimals robustly rather than matching exact glyphs.
const norm = (s: string) => s.replace(/\s/g, ' ')
const decimals = (s: string) => {
  const m = s.match(/[.,](\d+)(?!.*\d)/) // last decimal group
  return m ? m[1]!.length : 0
}

describe('i18n formatters — number & currency', () => {
  it('formats numbers per locale (grouping/decimal separators)', () => {
    expect(formatNumber(1234.5, 'ro')).toBe('1.234,5') // ro: dot group, comma decimal
    expect(formatNumber(1234.5, 'en')).toBe('1,234.5') // en: comma group, dot decimal
    expect(formatNumber(1234.5, 'ro-MD')).toBe('1.234,5') // full BCP-47 region honoured
  })

  it('falls back safely for an unknown locale', () => {
    expect(formatNumber(5, 'zz')).toBe('5')
  })

  it('formats currency by LOCALE, with the currency from the value (not the language)', () => {
    expect(norm(formatCurrency(1234.5, 'ro-MD', 'MDL'))).toContain('1.234,50')
    expect(norm(formatCurrency(1234.5, 'en-US', 'USD'))).toContain('$1,234.50')
    expect(norm(formatCurrency(1234.5, 'de-DE', 'EUR'))).toContain('1.234,50')
    expect(norm(formatCurrency(1234.5, 'de-DE', 'EUR'))).toContain('€')
    expect(norm(formatCurrency(1234.5, 'pt-BR', 'BRL'))).toContain('1.234,50')
    expect(norm(formatCurrency(1234.5, 'hi-IN', 'INR'))).toContain('1,234.50')
    // ar-SA renders with locale-specific glyphs — prove it applied the locale.
    expect(formatCurrency(1234.5, 'ar-SA', 'SAR').length).toBeGreaterThan(0)
    expect(formatCurrency(1234.5, 'ar-SA', 'SAR')).not.toBe(formatCurrency(1234.5, 'en-US', 'SAR'))
  })

  it('respects each currency’s fraction digits (0 / 2 / 3)', () => {
    // Sub-1000 values so the only separator present is the decimal one.
    expect(decimals(formatCurrency(5, 'ja-JP', 'JPY'))).toBe(0) // yen: no decimals
    expect(decimals(formatCurrency(5.5, 'en-US', 'USD'))).toBe(2) // dollar: 2
    expect(decimals(formatCurrency(5.5, 'en-US', 'BHD'))).toBe(3) // dinar: 3
    expect(norm(formatCurrency(1234, 'ja-JP', 'JPY'))).toContain('1,234') // grouping, no decimals
  })

  it('formats a currency the interface language does not use (currency ≠ language)', () => {
    expect(formatCurrency(10, 'ja-JP', 'USD')).toMatch(/\$|USD/)
    expect(decimals(formatCurrency(5, 'en-US', 'JPY'))).toBe(0)
  })

  it('formats percentages per locale', () => {
    expect(formatPercent(0.42, 'en')).toBe('42%')
    expect(formatPercent(0.125, 'en', 1)).toBe('12.5%')
    expect(norm(formatPercent(0.125, 'ro', 1))).toContain('12,5')
  })
})

describe('i18n formatters — dates, relative time, lists, durations', () => {
  const t = Date.UTC(2026, 6, 20, 9, 30) // 2026-07-20 09:30 UTC

  it('formats dates per locale', () => {
    expect(formatDate(t, 'en', { dateStyle: 'short', timeZone: 'UTC' })).toMatch(/7\/20\/(20)?26/)
    expect(formatDate(t, 'ro', { dateStyle: 'short', timeZone: 'UTC' })).toMatch(/20\.07\.2026/)
  })

  it('formats date-time honouring the timezone from the profile', () => {
    const tokyo = formatDateTime(t, 'en', 'Asia/Tokyo', { timeStyle: 'short', hour12: false })
    const utc = formatDateTime(t, 'en', 'UTC', { timeStyle: 'short', hour12: false })
    expect(tokyo).toContain('18:30') // +9h
    expect(utc).toContain('09:30')
  })

  it('formats relative time per locale', () => {
    expect(formatRelativeTime(-2, 'day', 'en')).toBe('2 days ago')
    expect(formatRelativeTime(3, 'day', 'ro')).toMatch(/3 zile/)
  })

  it('formats grammatical lists (never hand-concatenated)', () => {
    expect(formatList(['A', 'B', 'C'], 'en')).toBe('A, B, and C')
    expect(formatList(['A', 'B', 'C'], 'ro')).toContain('și')
  })

  it('formats durations from parts', () => {
    const out = formatDuration({ hours: 2, minutes: 30 }, 'en')
    expect(out).toMatch(/2/)
    expect(out).toMatch(/30/)
  })
})
