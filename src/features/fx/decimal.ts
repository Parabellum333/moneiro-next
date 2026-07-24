/**
 * Exact fixed-point decimal arithmetic for FX rates and money (Etapa 3C.6).
 * Rates and amounts enter and leave as decimal STRINGS; all arithmetic is BigInt
 * based. There is no parseFloat, Number or Math.pow anywhere in the money/rate
 * path, so the lexical value is preserved exactly and rounding happens only where
 * asked (half-up, at an explicit scale).
 */

export interface Dec {
  neg: boolean
  /** Unscaled integer coefficient (always >= 0). */
  coef: bigint
  /** Number of fractional digits. */
  scale: number
}

const DEC_RE = /^-?\d+(\.\d+)?$/

/** Losslessly parses a decimal string. Returns null for anything invalid. */
export function parseDec(input: string): Dec | null {
  const s = input.trim()
  if (!DEC_RE.test(s)) return null
  const neg = s.startsWith('-')
  const body = neg ? s.slice(1) : s
  const [intPart, fracPart = ''] = body.split('.')
  const digits = (intPart + fracPart).replace(/^0+(?=\d)/, '') || '0'
  return { neg, coef: BigInt(digits), scale: fracPart.length }
}

const pow10 = (n: number): bigint => 10n ** BigInt(n)

/** Canonical string, trailing zeros trimmed (but never below an integer). */
export function decToString(d: Dec): string {
  if (d.coef === 0n) return '0'
  const raw = d.coef.toString().padStart(d.scale + 1, '0')
  const cut = raw.length - d.scale
  const frac = raw.slice(cut).replace(/0+$/, '')
  const intPart = raw.slice(0, cut).replace(/^0+(?=\d)/, '')
  const sign = d.neg ? '-' : ''
  return frac ? `${sign}${intPart}.${frac}` : `${sign}${intPart}`
}

/** Rescales to a target scale. Increasing pads; decreasing rounds half-up. */
export function rescale(d: Dec, targetScale: number): Dec {
  if (targetScale === d.scale) return d
  if (targetScale > d.scale) {
    return { neg: d.neg, coef: d.coef * pow10(targetScale - d.scale), scale: targetScale }
  }
  const factor = pow10(d.scale - targetScale)
  const q = (d.coef + factor / 2n) / factor // half-up on the non-negative coefficient
  return { neg: d.neg, coef: q, scale: targetScale }
}

/** Exact multiplication (scale adds). */
export function mulDec(a: Dec, b: Dec): Dec {
  return { neg: a.neg !== b.neg, coef: a.coef * b.coef, scale: a.scale + b.scale }
}

/** Division to a fixed scale, half-up. Returns null on divide-by-zero. */
export function divDec(a: Dec, b: Dec, scale: number): Dec | null {
  if (b.coef === 0n) return null
  if (a.coef === 0n) return { neg: false, coef: 0n, scale }
  const num = a.coef * pow10(b.scale + scale)
  const den = b.coef * pow10(a.scale)
  const q = (num + den / 2n) / den // half-up (both operands non-negative)
  return { neg: a.neg !== b.neg, coef: q, scale }
}

export function isPositiveDec(d: Dec): boolean {
  return !d.neg && d.coef > 0n
}

/** -1 | 0 | 1 comparing a and b. */
export function cmpDec(a: Dec, b: Dec): number {
  if (a.neg !== b.neg) return a.neg ? -1 : 1
  const scale = Math.max(a.scale, b.scale)
  const av = rescale(a, scale).coef
  const bv = rescale(b, scale).coef
  const raw = av === bv ? 0 : av < bv ? -1 : 1
  return a.neg ? -raw : raw
}

/** Absolute difference as a canonical string. */
export function absDiff(a: string, b: string, scale = 12): string {
  const da = parseDec(a)
  const db = parseDec(b)
  if (!da || !db) return '0'
  const s = Math.max(da.scale, db.scale, scale > 12 ? 12 : scale)
  const diff = rescale(da, s).coef * (da.neg ? -1n : 1n) - rescale(db, s).coef * (db.neg ? -1n : 1n)
  const abs = diff < 0n ? -diff : diff
  return decToString({ neg: false, coef: abs, scale: s })
}
