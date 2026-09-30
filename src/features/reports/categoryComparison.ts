import { fromMinorUnits, toMinorUnits } from '@/features/finance/money'
import type { CategorySummary } from './reportModel'

/**
 * Track C, CI-A5 — category spending versus a comparison period.
 *
 * Both sides are the exact category summaries the Reports contract already
 * produces; this only pairs them by category identity and currency and takes
 * the difference. Currencies are never mixed.
 */

export const categoryIdentity = (row: Pick<CategorySummary, 'categoryId' | 'currency'>): string =>
  `${row.categoryId ?? 'uncategorized'}\u0000${row.currency}`

export interface CategoryDelta {
  previous: string
  /** current − previous (negative = spent less). */
  delta: string
}

export function categoryDeltas(
  current: readonly CategorySummary[],
  previous: readonly CategorySummary[],
): Map<string, CategoryDelta> {
  const prior = new Map(previous.map((row) => [categoryIdentity(row), row.expenseAmount]))
  const result = new Map<string, CategoryDelta>()
  for (const row of current) {
    const key = categoryIdentity(row)
    const before = prior.get(key) ?? '0.0000'
    result.set(key, {
      previous: fromMinorUnits(toMinorUnits(before)),
      delta: fromMinorUnits(toMinorUnits(row.expenseAmount) - toMinorUnits(before)),
    })
  }
  return result
}

/**
 * The comparable slice of the previous month for a month-to-date view:
 * its day 1 through the same day number (or its last day when shorter).
 */
export function comparablePreviousRange(today: string): { from: string; to: string } {
  const [y, m, d] = today.split('-').map(Number)
  const prevYear = m === 1 ? y! - 1 : y!
  const prevMonth = m === 1 ? 12 : m! - 1
  const prevDays = new Date(Date.UTC(prevYear, prevMonth, 0)).getUTCDate()
  const key = `${prevYear}-${String(prevMonth).padStart(2, '0')}`
  return { from: `${key}-01`, to: `${key}-${String(Math.min(d!, prevDays)).padStart(2, '0')}` }
}
