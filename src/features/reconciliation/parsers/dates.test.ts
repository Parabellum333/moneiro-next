import { describe, expect, it } from 'vitest'
import { parseCompactDate, parseDate } from './dates'

describe('parseDate', () => {
  it('parses ISO YYYY-MM-DD', () => {
    expect(parseDate('2026-07-23', 'YYYY-MM-DD')).toBe('2026-07-23')
  })
  it('parses DD/MM/YYYY', () => {
    expect(parseDate('23/07/2026', 'DD/MM/YYYY')).toBe('2026-07-23')
  })
  it('parses MM/DD/YYYY differently from DD/MM/YYYY (no guessing)', () => {
    expect(parseDate('07/08/2026', 'MM/DD/YYYY')).toBe('2026-07-08')
    expect(parseDate('07/08/2026', 'DD/MM/YYYY')).toBe('2026-08-07')
  })
  it('parses DD.MM.YYYY', () => {
    expect(parseDate('23.07.2026', 'DD.MM.YYYY')).toBe('2026-07-23')
  })
  it('parses 2-digit years via the 70 pivot', () => {
    expect(parseDate('23/07/26', 'DD/MM/YY')).toBe('2026-07-23')
    expect(parseDate('23/07/99', 'DD/MM/YY')).toBe('1999-07-23')
  })
  it('parses single-digit tokens', () => {
    expect(parseDate('3/7/2026', 'D/M/YYYY')).toBe('2026-07-03')
  })
  it('rejects an impossible day', () => {
    expect(parseDate('31/02/2026', 'DD/MM/YYYY')).toBeNull()
  })
  it('validates leap years', () => {
    expect(parseDate('29/02/2024', 'DD/MM/YYYY')).toBe('2024-02-29')
    expect(parseDate('29/02/2026', 'DD/MM/YYYY')).toBeNull()
  })
  it('returns null when the shape does not match', () => {
    expect(parseDate('not-a-date', 'YYYY-MM-DD')).toBeNull()
    expect(parseDate('', 'YYYY-MM-DD')).toBeNull()
  })
})

describe('parseCompactDate', () => {
  it('parses YYYYMMDD', () => {
    expect(parseCompactDate('20260723')).toBe('2026-07-23')
  })
  it('ignores a trailing time (OFX)', () => {
    expect(parseCompactDate('20260723120000.000[+2:EET]')).toBe('2026-07-23')
  })
  it('parses ISO for CAMT', () => {
    expect(parseCompactDate('2026-07-23')).toBe('2026-07-23')
  })
  it('rejects an invalid date', () => {
    expect(parseCompactDate('20260231')).toBeNull()
    expect(parseCompactDate('nope')).toBeNull()
  })
})
