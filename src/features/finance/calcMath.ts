/**
 * Shared exact fixed-point helpers for the product calculators. Rates and
 * growth factors use a 12-decimal fixed-point scale (RATE_SCALE); money stays
 * in scale-4 minor units (see money.ts). No Number/parseFloat/IEEE-754 is used
 * for any money or rate value — these are exact BigInt computations. Results are
 * ESTIMATES with stated assumptions, never financial advice.
 */

/** Fixed-point scale for rates and multiplicative factors (12 decimals). */
export const RATE_SCALE = 10n ** 12n

/** Rounds a non-negative division to the nearest integer (half up). */
export function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / 2n) / denominator
}

/** Ceiling division for non-negative integers. */
export function divCeil(numerator: bigint, denominator: bigint): bigint {
  if (numerator <= 0n) return 0n
  return (numerator + denominator - 1n) / denominator
}

/**
 * Parses a percentage decimal string (e.g. "19.99") to an integer scaled by
 * RATE_SCALE (12 decimals), exactly. Accepts comma decimals and a leading sign.
 */
export function percentToScaled(percent: string): bigint {
  const v = percent.trim().replace(',', '.')
  const neg = v.startsWith('-')
  const [intPart, fracRaw = ''] = v.replace('-', '').split('.')
  const frac = (fracRaw + '000000000000').slice(0, 12)
  const scaled = BigInt(intPart || '0') * RATE_SCALE + BigInt(frac || '0')
  return neg ? -scaled : scaled
}

/** Multiplies two RATE_SCALE fixed-point numbers, returning RATE_SCALE scale. */
export function mulFixed(a: bigint, b: bigint): bigint {
  return divRoundHalfUp(a * b, RATE_SCALE)
}

/**
 * Raises a RATE_SCALE fixed-point base to a non-negative integer power, exactly
 * (iterated fixed-point multiply). `n` is capped by the caller.
 */
export function powFixed(base: bigint, n: number): bigint {
  let result = RATE_SCALE
  for (let i = 0; i < n; i += 1) {
    result = mulFixed(result, base)
  }
  return result
}

/** Multiplies scale-4 money by a RATE_SCALE fraction, returning scale-4 money. */
export function moneyTimesFraction(money4: bigint, fraction: bigint): bigint {
  const neg = money4 < 0n !== fraction < 0n
  const mag = divRoundHalfUp(
    (money4 < 0n ? -money4 : money4) * (fraction < 0n ? -fraction : fraction),
    RATE_SCALE,
  )
  return neg ? -mag : mag
}
