import { describe, expect, it } from 'vitest'
import { cmpDec, decToString, divDec, mulDec, parseDec, rescale } from './decimal'
import { chainRates, convertAmount, crossRate, invertRate, relativeDifferencePercent } from './fxMath'

describe('decimal — lossless parse/format', () => {
  it('round-trips and trims trailing zeros', () => {
    const cases: [string, string][] = [['1.1392', '1.1392'], ['-0.50', '-0.5'], ['100', '100'], ['0', '0'], ['0.0500', '0.05']]
    for (const [inp, out] of cases) {
      expect(decToString(parseDec(inp)!)).toBe(out)
    }
  })
  it('rejects non-decimals', () => {
    expect(parseDec('abc')).toBeNull()
    expect(parseDec('1.2.3')).toBeNull()
    expect(parseDec('')).toBeNull()
  })
  it('multiplies exactly and rounds half-up on rescale', () => {
    expect(decToString(mulDec(parseDec('100')!, parseDec('1.1392')!))).toBe('113.92')
    expect(decToString(rescale(parseDec('1.1392')!, 2))).toBe('1.14')
    expect(decToString(rescale(parseDec('1.125')!, 2))).toBe('1.13') // half-up
  })
  it('divides to a fixed scale (half-up), guards divide-by-zero', () => {
    expect(decToString(divDec(parseDec('1')!, parseDec('4')!, 10)!)).toBe('0.25')
    expect(decToString(divDec(parseDec('1')!, parseDec('3')!, 10)!)).toBe('0.3333333333')
    expect(divDec(parseDec('1')!, parseDec('0')!, 10)).toBeNull()
  })
  it('compares', () => {
    expect(cmpDec(parseDec('1.10')!, parseDec('1.1')!)).toBe(0)
    expect(cmpDec(parseDec('1.2')!, parseDec('1.19')!)).toBe(1)
    expect(cmpDec(parseDec('-1')!, parseDec('0')!)).toBe(-1)
  })
})

describe('fxMath — inverse, cross, convert', () => {
  it('inverts exactly for terminating reciprocals', () => {
    expect(invertRate('2')).toBe('0.5')
    expect(invertRate('4')).toBe('0.25')
    expect(invertRate('0.5')).toBe('2')
    expect(invertRate('1.25')).toBe('0.8')
  })
  it('inverse round-trips a non-terminating rate within precision', () => {
    const inv = invertRate('1.1392') // ≈ 0.8778...
    // amount 100 EUR→USD then back to EUR is exactly 100 (rounded to cents)
    const usd = convertAmount('100', '1.1392', 2)
    expect(convertAmount(usd, inv, 2)).toBe('100')
  })
  it('computes an exact cross-rate off a common base', () => {
    // EUR→USD = 1.1392, EUR→RON = 5.0  ⇒  USD→RON = 5 / 1.1392
    expect(crossRate('1.1392', '5.0')).toBe(decToString(divDec(parseDec('5.0')!, parseDec('1.1392')!, 10)!))
    // A round number: EUR→USD = 2, EUR→GBP = 1 ⇒ USD→GBP = 0.5
    expect(crossRate('2', '1')).toBe('0.5')
  })
  it('converts with rounding only at the final amount', () => {
    expect(convertAmount('100', '1.1392', 2)).toBe('113.92')
    expect(convertAmount('100', '1.1392', 0)).toBe('114') // JPY-like, 0 decimals
    // Exact decimal precision where a float would drift (0.1*0.2).
    expect(convertAmount('0.1', '0.2', 4)).toBe('0.02')
  })
  it('chains rates exactly', () => {
    expect(chainRates('2', '3', '0.5')).toBe('3')
  })
  it('quantifies a reference-vs-bank difference as a signed percentage', () => {
    expect(relativeDifferencePercent('1.00', '1.05')).toBe('5')
    expect(relativeDifferencePercent('1.00', '0.98')).toBe('-2')
  })
  it('rejects invalid rates/amounts', () => {
    expect(() => invertRate('0')).toThrow()
    expect(() => invertRate('-1')).toThrow()
    expect(() => convertAmount('abc', '1.1', 2)).toThrow()
  })
})
