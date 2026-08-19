import { divRoundHalfUp } from '@/features/finance/calcMath'
import { fromMinorUnits, roundToDecimals, toMinorUnits } from '@/features/finance/money'

/**
 * Emergency-fund maths — pure and exact (BigInt money, no float). The target is
 * essential monthly spend × the chosen months of cover. The monthly figure is
 * either the real average of CLEARED essential expenses (household base
 * currency) or a manual value when history is insufficient. Nothing is
 * invented; it is guidance, not financial advice.
 *
 * Premium 1.0 Gate 9b-e-d-b — this used to receive a LIST of expenses and do
 * the essential-category filtering, the cleared/pending split and the summing
 * itself. It no longer does, because the list it was given could never be
 * trusted to be complete: it came from the household-wide transactions query,
 * capped at 100 rows before any narrowing (finding F-9b-e-1). The summing now
 * happens in `summarize_essential_spend`, where every row is visible.
 *
 * What stayed here is everything that is a FORMULA rather than a query: the
 * average, the target, the deficit, the months of cover, the rounding. That
 * boundary is deliberate — splitting a money formula across SQL and TypeScript
 * would mean two rounding models for one number.
 */

export interface EmergencyFundInput {
  /**
   * Cleared essential spending across the whole window, in the household base
   * currency — the aggregate's total, not a page of it.
   */
  clearedTotal: string
  /** Pending essential spending: reported separately, never averaged. */
  pendingTotal: string
  /**
   * Essential expenses with no known base amount. Counted so the panel can
   * disclose an incomplete picture; never summed as if they were zero.
   */
  unconvertedCount: number
  /** Number of months the window spans (the divisor for the average). */
  monthsOfHistory: number
  monthsTarget: number
  /** Money currently in the fund (dedicated balance or reserved amount). */
  currentAmount: string
  /** Overrides the computed average when set (history insufficient / user choice). */
  manualMonthlyEssential?: string | null
  currencyDecimals: number
}

export interface EmergencyFundResult {
  monthlyEssential: string
  target: string
  current: string
  deficit: string
  /** Months of cover the current amount buys at the monthly essential spend. */
  monthsCovered: string
  /** Sum of pending essential expenses (shown separately, not in the average). */
  pendingExcluded: string
  /** Essential expenses with no base-currency conversion — warned, never summed. */
  unconvertedCount: number
  usedManual: boolean
  insufficientHistory: boolean
}

export function computeEmergencyFund(input: EmergencyFundInput): EmergencyFundResult {
  const decimals = input.currencyDecimals
  const round = (v4: bigint) => toMinorUnits(roundToDecimals(fromMinorUnits(v4), decimals))

  const clearedTotal = toMinorUnits(input.clearedTotal)
  const pendingTotal = toMinorUnits(input.pendingTotal)
  const unconvertedCount = Math.max(0, Math.trunc(input.unconvertedCount))

  const months = Math.max(0, Math.trunc(input.monthsOfHistory))
  const hasHistory = months > 0 && clearedTotal > 0n
  const usedManual = Boolean(input.manualMonthlyEssential && input.manualMonthlyEssential.trim() !== '')

  let monthly4: bigint
  let insufficientHistory = false
  if (usedManual) {
    monthly4 = round(toMinorUnits(input.manualMonthlyEssential!))
  } else if (hasHistory) {
    monthly4 = round(divRoundHalfUp(clearedTotal, BigInt(months)))
  } else {
    monthly4 = 0n
    insufficientHistory = true
  }

  const monthsTarget = Math.max(0, Math.trunc(input.monthsTarget))
  const target4 = monthly4 * BigInt(monthsTarget)
  const current4 = toMinorUnits(input.currentAmount)
  const deficit4 = target4 - current4 > 0n ? target4 - current4 : 0n
  // months covered = current / monthly, as a scale-4 ratio string.
  const monthsCovered4 = monthly4 > 0n ? divRoundHalfUp(current4 * 10_000n, monthly4) : 0n

  return {
    monthlyEssential: fromMinorUnits(monthly4),
    target: fromMinorUnits(target4),
    current: fromMinorUnits(current4),
    deficit: fromMinorUnits(deficit4),
    monthsCovered: fromMinorUnits(monthsCovered4),
    pendingExcluded: fromMinorUnits(pendingTotal),
    unconvertedCount,
    usedManual,
    insufficientHistory,
  }
}
