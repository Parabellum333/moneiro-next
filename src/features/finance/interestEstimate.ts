import { fromMinorUnits, toMinorUnits } from './money'
import { RATE_SCALE, divRoundHalfUp, percentToScaled } from './calcMath'

/**
 * Editable interest SUGGESTION for a debt payment, using exact BigInt money:
 *   interest = outstanding principal × APR/100 × days / basis
 * with an actual/365 or actual/360 day-count basis (APR 0 → 0). This is only a
 * suggestion — the amount actually stored is the value the user confirms from
 * their statement or contract. Never presented as the bank's figure.
 */

export type DayCountBasis = 'actual_365' | 'actual_360'

export interface InterestEstimateInput {
  /** Outstanding principal as a positive decimal string. */
  principal: string
  /** Annual percentage rate as a decimal string, e.g. "19.99". */
  apr: string
  /** Number of days the interest accrues over. */
  days: number
  basis: DayCountBasis
}

export interface InterestEstimate {
  interest: string
  days: number
  assumptions: string[]
}

/** Whole days between two YYYY-MM-DD dates (UTC, no time-zone drift). */
export function daysBetween(fromISO: string, toISO: string): number {
  const [fy = 0, fm = 1, fd = 1] = fromISO.split('-').map(Number)
  const [ty = 0, tm = 1, td = 1] = toISO.split('-').map(Number)
  const from = Date.UTC(fy, fm - 1, fd)
  const to = Date.UTC(ty, tm - 1, td)
  return Math.round((to - from) / 86_400_000)
}

/** Estimates accrued interest. The result is clearly an estimate, not advice. */
export function estimateInterest(input: InterestEstimateInput): InterestEstimate {
  const assumptions = [
    'planning.debtPay.assumptionEstimate',
    'finance.calc.assumptionNotAdvice',
  ]
  const principal4 = toMinorUnits(input.principal)
  const days = Math.max(0, Math.trunc(input.days))
  const aprScaled = percentToScaled(input.apr)
  const basisDays = input.basis === 'actual_360' ? 360n : 365n

  if (principal4 <= 0n || aprScaled <= 0n || days === 0) {
    return { interest: '0.0000', days, assumptions }
  }

  // interest4 = principal4 · aprScaled · days / (RATE_SCALE · 100 · basisDays)
  const interest4 = divRoundHalfUp(
    principal4 * aprScaled * BigInt(days),
    RATE_SCALE * 100n * basisDays,
  )
  return { interest: fromMinorUnits(interest4), days, assumptions }
}
