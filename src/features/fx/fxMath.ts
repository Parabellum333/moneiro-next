import { cmpDec, decToString, divDec, isPositiveDec, mulDec, parseDec, rescale } from './decimal'

/**
 * Exact FX rate operations (inverse, cross-rate, conversion). Everything is a
 * decimal string in and out; rounding only ever happens at the final amount, to
 * the currency's monetary precision. No floats.
 */

/** Working precision for stored/derived rates. */
export const RATE_SCALE = 10

export class FxMathError extends Error {}

function requirePositiveRate(rate: string): void {
  const d = parseDec(rate)
  if (!d || !isPositiveDec(d)) throw new FxMathError(`invalid rate: ${rate}`)
}

/** 1 / rate, to RATE_SCALE decimals (half-up). */
export function invertRate(rate: string): string {
  requirePositiveRate(rate)
  const one = parseDec('1')!
  const q = divDec(one, parseDec(rate)!, RATE_SCALE)
  if (!q) throw new FxMathError('cannot invert zero')
  return decToString(q)
}

/**
 * Cross rate A→C from two quotes off a common base (base→A and base→C):
 *   A→C = (base→C) / (base→A).
 */
export function crossRate(baseToA: string, baseToC: string): string {
  requirePositiveRate(baseToA)
  requirePositiveRate(baseToC)
  const q = divDec(parseDec(baseToC)!, parseDec(baseToA)!, RATE_SCALE)
  if (!q) throw new FxMathError('cannot cross-divide by zero')
  return decToString(q)
}

/** Multiplies a chain of rates exactly, presenting the result at RATE_SCALE. */
export function chainRates(...rates: string[]): string {
  let acc = parseDec('1')!
  for (const r of rates) {
    requirePositiveRate(r)
    acc = mulDec(acc, parseDec(r)!)
  }
  return decToString(rescale(acc, RATE_SCALE))
}

/**
 * Converts an amount (decimal string) at a rate, rounding ONLY the final amount
 * to `resultDecimals` monetary places (half-up). The multiplication itself is
 * exact.
 */
export function convertAmount(amount: string, rate: string, resultDecimals: number): string {
  const a = parseDec(amount)
  if (!a) throw new FxMathError(`invalid amount: ${amount}`)
  requirePositiveRate(rate)
  const product = mulDec(a, parseDec(rate)!)
  const scale = Math.max(0, Math.min(8, Math.trunc(resultDecimals)))
  return decToString(rescale(product, scale))
}

/** True when the two currency codes are the same (case-insensitive). */
export function isIdentity(base: string, quote: string): boolean {
  return base.trim().toUpperCase() === quote.trim().toUpperCase()
}

/**
 * Relative difference |a-b|/b as a percentage string (RATE_SCALE precision),
 * used to compare a reference rate against a BANK_ACTUAL rate. Neither is
 * declared "wrong" — this only quantifies the gap.
 */
export function relativeDifferencePercent(reference: string, actual: string): string {
  const ref = parseDec(reference)
  const act = parseDec(actual)
  if (!ref || !act || !isPositiveDec(ref)) throw new FxMathError('invalid rates for comparison')
  const diff = { neg: cmpDec(act, ref) < 0, coef: 0n, scale: 0 }
  // |actual - reference|
  const hi = cmpDec(act, ref) >= 0 ? act : ref
  const lo = cmpDec(act, ref) >= 0 ? ref : act
  const scale = Math.max(hi.scale, lo.scale)
  const absCoef = rescale(hi, scale).coef - rescale(lo, scale).coef
  const abs = { neg: false, coef: absCoef, scale }
  const ratio = divDec(abs, ref, RATE_SCALE)
  if (!ratio) throw new FxMathError('cannot compute difference')
  const pct = mulDec(ratio, parseDec('100')!)
  return (diff.neg ? '-' : '') + decToString(rescale(pct, 4))
}
