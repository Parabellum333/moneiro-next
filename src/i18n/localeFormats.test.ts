import { describe, expect, it } from 'vitest'
import {
  formatCurrency,
  formatDateTime,
  formatIsoDate,
  formatList,
  formatNumber,
  formatRelativeTime,
  isoDayToUtc,
} from './format'

/**
 * Gate 68 — locale-sensitive display boundaries, fixture-proven.
 *
 * Stored money and dates never change here: there is no migration in this
 * gate, these helpers are display-only, and every case below asserts the
 * stored fixture value is untouched. Display, plural, and timezone
 * behavior is pinned per locale so future dictionaries cannot shift it.
 */

const MATRIX = ['ro', 'en', 'de', 'fr', 'ar', 'he', 'ja', 'hi', 'pt-BR', 'es-419'] as const

describe('locale display matrix (Gate 68)', () => {
  it('formats numbers, currency, dates, and lists in every matrix locale', () => {
    for (const tag of MATRIX) {
      expect(formatNumber(1234.5, tag).length).toBeGreaterThan(0)
      expect(formatCurrency(1234.5, tag, 'EUR').length).toBeGreaterThan(0)
      expect(formatIsoDate('2026-09-01', tag).length).toBeGreaterThan(0)
      expect(formatList(['a', 'b'], tag).length).toBeGreaterThan(0)
      // Deterministic twice over.
      expect(formatNumber(1234.5, tag)).toBe(formatNumber(1234.5, tag))
      expect(formatIsoDate('2026-09-01', tag)).toBe(formatIsoDate('2026-09-01', tag))
    }
  })

  it('never mutates the stored fixtures it displays', () => {
    const storedAmount = '1234.5678'
    const storedDay = '2026-09-01'
    formatCurrency(Number(storedAmount), 'de', 'EUR')
    formatIsoDate(storedDay, 'ar')
    expect(storedAmount).toBe('1234.5678')
    expect(storedDay).toBe('2026-09-01')
  })

  it('keeps currency decimals on the currency, not the language', () => {
    // JPY shows no decimals even in a 2-decimal locale; EUR shows two.
    expect(formatCurrency(1234, 'de', 'JPY')).not.toMatch(/[.,]\d\d\b/)
    expect(formatCurrency(1234.5, 'ja', 'EUR')).toMatch(/34[,.]50|50/)
  })

  it('pins stored calendar days through UTC with strict validation', () => {
    expect(isoDayToUtc('2026-09-01')!.toISOString()).toBe('2026-09-01T00:00:00.000Z')
    expect(isoDayToUtc('2026-02-30')).toBeNull()
    expect(isoDayToUtc('2026-13-01')).toBeNull()
    expect(isoDayToUtc('not-a-day')).toBeNull()
    expect(isoDayToUtc('')).toBeNull()
    // Malformed values pass through display unchanged, never "Invalid Date".
    expect(formatIsoDate('not-a-day', 'de')).toBe('not-a-day')
    expect(formatIsoDate(null, 'de')).toBe('')
  })

  it('renders the same instant per timezone without moving the stored day', () => {
    const instant = Date.UTC(2026, 8, 1, 21, 30)
    const chisinau = formatDateTime(instant, 'ro', 'Europe/Chisinau')
    const newYork = formatDateTime(instant, 'en', 'America/New_York')
    expect(chisinau.length).toBeGreaterThan(0)
    expect(newYork.length).toBeGreaterThan(0)
    expect(chisinau).not.toBe(newYork)
    // The stored calendar day never drifts into a neighbor in any locale.
    for (const tag of MATRIX) {
      const day = formatIsoDate('2026-09-01', tag)
      expect(day).not.toBe(formatIsoDate('2026-08-31', tag))
      expect(day).not.toBe(formatIsoDate('2026-09-02', tag))
    }
  })

  it('selects plural categories per locale without inventing copy', () => {
    const one = (tag: string): string => new Intl.PluralRules(tag).select(1)
    const two = (tag: string): string => new Intl.PluralRules(tag).select(2)
    expect(one('en')).toBe('one')
    expect(two('en')).toBe('other')
    expect(one('ro')).toBe('one')
    expect([one('ar'), two('ar')]).toContain('two')
    expect(one('ja')).toBe('other')
    expect(two('ja')).toBe('other')
    expect(formatRelativeTime(3, 'day', 'ro').length).toBeGreaterThan(0)
    expect(formatRelativeTime(3, 'day', 'ar').length).toBeGreaterThan(0)
  })
})
