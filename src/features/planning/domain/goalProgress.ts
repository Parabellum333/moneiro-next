import { fromMinorUnits, toMinorUnits } from '@/features/finance/money'

/**
 * Pure, exact derivation of a goal's progress (BigInt money, no float). A goal
 * never holds money: a dedicated goal's progress is its linked account's real
 * positive balance; a virtual goal's progress is the reserved total from the
 * ledger. Never invents a percentage when the target is missing or zero.
 */

export interface GoalProgressInput {
  fundingMode: 'dedicated_account' | 'virtual_reserve'
  targetAmount: string
  /** Linked account balance (dedicated goals). */
  linkedAccountBalance?: string | null
  /** Reserved total from the ledger (virtual goals). */
  reservedTotal?: string | null
}

export interface GoalProgress {
  current: string
  remaining: string
  /** Whole-percent 0..100, or null when the target is invalid/zero. */
  percent: number | null
  reached: boolean
}

export function computeGoalProgress(input: GoalProgressInput): GoalProgress {
  const target = toMinorUnits(input.targetAmount)
  const raw =
    input.fundingMode === 'dedicated_account'
      ? toMinorUnits(input.linkedAccountBalance ?? '0')
      : toMinorUnits(input.reservedTotal ?? '0')
  const current = raw > 0n ? raw : 0n
  const remaining = target - current > 0n ? target - current : 0n
  const percent =
    target > 0n ? Number((current * 100n) / target) : null
  return {
    current: fromMinorUnits(current),
    remaining: fromMinorUnits(remaining),
    percent: percent === null ? null : Math.max(0, Math.min(100, percent)),
    reached: target > 0n && current >= target,
  }
}
