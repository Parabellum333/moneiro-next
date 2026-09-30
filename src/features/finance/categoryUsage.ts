/**
 * Track C, CI-C13 — order categories by how often this household uses them.
 *
 * Counts come from the household's own recent ledger (the Reports category
 * contract over the last 90 days); nothing is tracked, stored or sent
 * anywhere. Ordering is stable: equal counts keep their original order, and a
 * category with no recent use keeps its place after the used ones.
 */

export const USAGE_WINDOW_DAYS = 90

export function orderByUsage<T extends { id: string }>(
  categories: readonly T[],
  usage: ReadonlyMap<string, number> | undefined,
): T[] {
  if (!usage || usage.size === 0) return [...categories]
  return categories
    .map((category, index) => ({ category, index, count: usage.get(category.id) ?? 0 }))
    .sort((a, b) => b.count - a.count || a.index - b.index)
    .map((entry) => entry.category)
}

/** Sums transaction counts per category id across currencies and statuses. */
export function usageFromReport(
  rows: readonly { categoryId: string | null; transactionCount: number }[],
): Map<string, number> {
  const usage = new Map<string, number>()
  for (const row of rows) {
    if (!row.categoryId) continue
    usage.set(row.categoryId, (usage.get(row.categoryId) ?? 0) + row.transactionCount)
  }
  return usage
}
