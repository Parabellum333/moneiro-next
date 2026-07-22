import { describe, expect, it } from 'vitest'
import { formatCurrency, formatNumber, formatPercent } from './format'

describe('i18n formatters', () => {
  it('formats numbers per locale', () => {
    // Romanian uses "." as grouping separator.
    expect(formatNumber(1234.5, 'ro')).toBe('1.234,5')
    // English uses "," as grouping separator.
    expect(formatNumber(1234.5, 'en')).toBe('1,234.5')
  })

  it('formats currency with the language default', () => {
    const ron = formatCurrency(1200, 'ro')
    expect(ron).toContain('1.200')
    expect(ron.toUpperCase()).toContain('RON')
  })

  it('honours an explicit currency override', () => {
    expect(formatCurrency(10, 'en', 'EUR')).toContain('€')
  })

  it('formats percentages', () => {
    expect(formatPercent(0.42, 'en')).toBe('42%')
  })

  it('falls back safely for unknown languages', () => {
    expect(formatNumber(5, 'zz')).toBe('5')
  })
})
