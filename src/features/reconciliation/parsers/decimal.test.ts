import { describe, expect, it } from 'vitest'
import { parseMagnitude, parseSignedDecimal } from './decimal'

describe('parseSignedDecimal', () => {
  it('parses a plain decimal with a point', () => {
    expect(parseSignedDecimal('1234.56')).toBe('1234.56')
  })
  it('parses a decimal comma (explicit)', () => {
    expect(parseSignedDecimal('1234,56', { decimalSeparator: ',' })).toBe('1234.56')
  })
  it('strips a point thousands separator with a decimal comma', () => {
    expect(parseSignedDecimal('1.234,56', { decimalSeparator: ',', thousandsSeparator: '.' })).toBe('1234.56')
  })
  it('strips a comma thousands separator with a decimal point', () => {
    expect(parseSignedDecimal('1,234.56', { decimalSeparator: '.', thousandsSeparator: ',' })).toBe('1234.56')
  })
  it('auto-detects decimal comma when it is the rightmost separator', () => {
    expect(parseSignedDecimal('1.234,56')).toBe('1234.56')
  })
  it('auto-detects decimal point when it is the rightmost separator', () => {
    expect(parseSignedDecimal('1,234.56')).toBe('1234.56')
  })
  it('treats a single separator with exactly 3 trailing digits as thousands', () => {
    expect(parseSignedDecimal('1,234')).toBe('1234')
    expect(parseSignedDecimal('1.234')).toBe('1234')
  })
  it('keeps a single separator with 1-2 trailing digits as decimal', () => {
    expect(parseSignedDecimal('1234,5')).toBe('1234.5')
    expect(parseSignedDecimal('12,50')).toBe('12.5')
  })
  it('handles a leading minus', () => {
    expect(parseSignedDecimal('-42.10')).toBe('-42.1')
  })
  it('handles a trailing minus (some banks)', () => {
    expect(parseSignedDecimal('42.10-')).toBe('-42.1')
  })
  it('handles accounting parentheses as negative', () => {
    expect(parseSignedDecimal('(123.45)')).toBe('-123.45')
  })
  it('strips a currency symbol', () => {
    expect(parseSignedDecimal('RON 1.234,56')).toBe('1234.56')
    expect(parseSignedDecimal('$1,234.56')).toBe('1234.56')
  })
  it('strips a space thousands separator', () => {
    expect(parseSignedDecimal('1 234,56', { decimalSeparator: ',' })).toBe('1234.56')
  })
  it('normalizes negative zero to 0', () => {
    expect(parseSignedDecimal('-0.00')).toBe('0')
  })
  it('returns null on empty or non-numeric', () => {
    expect(parseSignedDecimal('')).toBeNull()
    expect(parseSignedDecimal('   ')).toBeNull()
    expect(parseSignedDecimal('abc')).toBeNull()
  })
  it('never loses precision (no float rounding)', () => {
    expect(parseSignedDecimal('0.1')).toBe('0.1')
    expect(parseSignedDecimal('100000000000.01')).toBe('100000000000.01')
  })
})

describe('parseMagnitude', () => {
  it('returns the absolute value', () => {
    expect(parseMagnitude('-42.10')).toBe('42.1')
    expect(parseMagnitude('42.10')).toBe('42.1')
  })
  it('returns null on empty', () => {
    expect(parseMagnitude('')).toBeNull()
  })
})
