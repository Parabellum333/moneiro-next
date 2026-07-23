import { divRoundHalfUp } from '@/features/finance/calcMath'
import { fromMinorUnits, roundToDecimals, toMinorUnits } from '@/features/finance/money'

/**
 * Emergency-fund maths — pure and exact (BigInt money, no float). The target is
 * essential monthly spend × the chosen months of cover. The monthly figure is
 * either the real average of CLEARED essential expenses (base currency,
 * transfers/income excluded, unconverted amounts excluded and flagged) or a
 * manual value when history is insufficient. Nothing is invented; it is guidance,
 * not financial advice.
 */

export interface EssentialExpense {
  category_id: string | null
  /** Amount in the household base currency, or null when no rate is known. */
  base_amount: string | null
  status: 'cleared' | 'pending'
}

export interface EmergencyFundInput {
  essentialCategoryIds: string[]
  /** Base-currency expense transactions in the averaging window. */
  expenses: EssentialExpense[]
  /** Number of months the window spans (for the average). */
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
  const essential = new Set(input.essentialCategoryIds)

  let clearedTotal = 0n
  let pendingTotal = 0n
  let unconvertedCount = 0
  for (const e of input.expenses) {
    if (!e.category_id || !essential.has(e.category_id)) continue
    if (e.base_amount == null) {
      unconvertedCount += 1
      continue
    }
    if (e.status === 'pending') pendingTotal += toMinorUnits(e.base_amount)
    else clearedTotal += toMinorUnits(e.base_amount)
  }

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
