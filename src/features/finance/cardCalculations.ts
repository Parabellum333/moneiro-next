import { fromMinorUnits, toMinorUnits } from './money'
import { divRoundHalfUp, moneyTimesFraction, percentToScaled } from './calcMath'

/**
 * Credit-card estimates with exact decimal arithmetic (BigInt). Estimates only;
 * they never change a real balance.
 */

export interface UtilizationInput {
  /** Amount owed as a positive decimal string. */
  owed: string
  /** Credit limit as a positive decimal string, or null when unknown. */
  limit: string | null
}

export interface UtilizationResult {
  used: string
  /** Remaining credit (limit - owed); may be negative when over the limit. */
  available: string
  /** Utilization percent (integer, rounded); null when no valid limit. */
  percent: number | null
  overLimit: boolean
}

/** Credit used / available / utilization %, with an over-limit flag. */
export function cardUtilization(input: UtilizationInput): UtilizationResult {
  const owed4 = toMinorUnits(input.owed)
  const used4 = owed4 > 0n ? owed4 : 0n
  const limit4 = input.limit ? toMinorUnits(input.limit) : 0n

  if (limit4 <= 0n) {
    return { used: fromMinorUnits(used4), available: '0.0000', percent: null, overLimit: false }
  }

  const available4 = limit4 - used4
  const percent = Number(divRoundHalfUp(used4 * 100n, limit4))
  return {
    used: fromMinorUnits(used4),
    available: fromMinorUnits(available4),
    percent,
    overLimit: used4 > limit4,
  }
}

export type MinPaymentMode = 'fixed' | 'percent' | 'percent_or_floor'

export interface MinPaymentInput {
  owed: string
  mode: MinPaymentMode | null
  /** Fixed monthly amount (used when mode = 'fixed'). */
  fixed: string | null
  /** Percentage of the balance (used for percent modes). */
  percent: string | null
  /** Floor amount (used when mode = 'percent_or_floor'). */
  floor: string | null
}

/**
 * Estimates the monthly minimum payment for the configured mode:
 *   fixed             -> the fixed amount
 *   percent           -> balance * percent
 *   percent_or_floor  -> max(balance * percent, floor)
 * Capped at the amount owed (you never owe a minimum above the balance).
 */
export function estimateMinPayment(input: MinPaymentInput): string {
  const owed4 = toMinorUnits(input.owed)
  if (owed4 <= 0n) return '0.0000'

  let estimate4: bigint
  if (input.mode === 'fixed') {
    estimate4 = input.fixed ? toMinorUnits(input.fixed) : 0n
  } else if (input.mode === 'percent' || input.mode === 'percent_or_floor') {
    const fraction = divRoundHalfUp(
      percentToScaled(input.percent ?? '0'),
      100n,
    ) // percent as a RATE_SCALE fraction
    const byPercent4 = moneyTimesFraction(owed4, fraction)
    const floor4 =
      input.mode === 'percent_or_floor' && input.floor ? toMinorUnits(input.floor) : 0n
    estimate4 = byPercent4 > floor4 ? byPercent4 : floor4
  } else {
    estimate4 = 0n
  }

  // Never require more than the balance.
  if (estimate4 > owed4) estimate4 = owed4
  return fromMinorUnits(estimate4)
}
