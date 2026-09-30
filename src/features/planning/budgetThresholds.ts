import { toMinorUnits } from '@/features/finance/money'

/**
 * Track C, CI-A7 — budget categories near or over their plan this month.
 *
 * Spent is cleared + pending (a pending card payment is already money gone),
 * exactly the two columns `budget_progress` returns. Categories without a
 * positive plan are ignored. Pure comparisons on exact minor units.
 */

/** "Near" starts at this share of the plan. */
export const BUDGET_NEAR_PERCENT = 80n

export interface BudgetRow {
  category_id: string
  planned: string
  spent_cleared: string
  spent_pending: string
}

export interface BudgetThresholds {
  /** Categories whose spending exceeds the plan. */
  over: string[]
  /** Categories at or above BUDGET_NEAR_PERCENT of the plan, not over it. */
  near: string[]
}

export function budgetThresholds(rows: readonly BudgetRow[]): BudgetThresholds {
  const over: string[] = []
  const near: string[] = []
  for (const row of rows) {
    const planned = toMinorUnits(row.planned)
    if (planned <= 0n) continue
    const spent = toMinorUnits(row.spent_cleared) + toMinorUnits(row.spent_pending)
    if (spent > planned) over.push(row.category_id)
    else if (spent * 100n >= planned * BUDGET_NEAR_PERCENT) near.push(row.category_id)
  }
  return { over, near }
}

export interface AlertAccount {
  balance: string
  is_liability: boolean
  is_archived: boolean
}

/** Active asset accounts (not debts) whose balance is below zero. */
export function negativeAccountCount(accounts: readonly AlertAccount[]): number {
  return accounts.filter((a) => !a.is_archived && !a.is_liability && toMinorUnits(a.balance) < 0n).length
}
