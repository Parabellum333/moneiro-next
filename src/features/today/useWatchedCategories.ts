import { useQuery } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { useCurrentBudget } from '@/features/planning/useCurrentBudget'
import { getSpendingByCategory } from '@/features/reports/reportService'
import { categorySummary } from '@/features/reports/reportModel'
import { categoryDeltas, categoryIdentity, comparablePreviousRange } from '@/features/reports/categoryComparison'
import { useCategoryWatchlist } from '@/features/reports/useCategoryWatchlist'

export interface WatchedCategoryRow {
  categoryId: string
  currency: string
  spent: string
  previousSameDays: string
  delta: string
  /** This month's planned budget, when the category is budgeted in this currency. */
  planned: string | null
}

export interface WatchedCategories {
  hasWatchlist: boolean
  watchedIds: string[]
  isLoading: boolean
  isError: boolean
  rows: WatchedCategoryRow[]
  retry: () => void
}

/**
 * Track C, CI-A5 — month-to-date spending for the categories the user stars
 * in Reports, versus the previous month through the same day, read through
 * the existing category report contract (cleared + pending).
 */
export function useWatchedCategories(): WatchedCategories {
  const household = useHousehold()
  const today = useProfileToday()
  const { watched } = useCategoryWatchlist()
  const ids = [...watched].sort()
  const monthStart = `${today.slice(0, 7)}-01`
  const prior = comparablePreviousRange(today)
  const enabled = Boolean(household.data) && ids.length > 0

  const current = useQuery({
    queryKey: ['watched-categories', household.data, ids, monthStart, today],
    queryFn: () =>
      getSpendingByCategory({ householdId: household.data!, dateFrom: monthStart, dateTo: today, categoryIds: ids }),
    enabled,
  })
  const previous = useQuery({
    queryKey: ['watched-categories', household.data, ids, prior.from, prior.to],
    queryFn: () =>
      getSpendingByCategory({ householdId: household.data!, dateFrom: prior.from, dateTo: prior.to, categoryIds: ids }),
    enabled,
  })
  const budget = useCurrentBudget()

  const currentRows = categorySummary(current.data ?? [], 'all')
  const previousRows = categorySummary(previous.data ?? [], 'all')
  const deltas = categoryDeltas(currentRows, previousRows)
  const plannedBy = new Map(
    budget.rows.map((r) => [categoryIdentity({ categoryId: r.category_id, currency: r.currency }), r.planned]),
  )

  // Every watched category appears, even with nothing spent yet this month.
  const seen = new Set(currentRows.map((r) => categoryIdentity(r)))
  const zeroRows = previousRows.filter((r) => !seen.has(categoryIdentity(r)))
  const rows: WatchedCategoryRow[] = [
    ...currentRows.flatMap((r) => {
      if (!r.categoryId) return []
      const key = categoryIdentity(r)
      const d = deltas.get(key)
      return [
        {
          categoryId: r.categoryId,
          currency: r.currency,
          spent: r.expenseAmount,
          previousSameDays: d?.previous ?? '0.0000',
          delta: d?.delta ?? r.expenseAmount,
          planned: plannedBy.get(key) ?? null,
        },
      ]
    }),
    ...zeroRows.flatMap((r) =>
      r.categoryId
        ? [
            {
              categoryId: r.categoryId,
              currency: r.currency,
              spent: '0.0000',
              previousSameDays: r.expenseAmount,
              delta: `-${r.expenseAmount}`,
              planned: plannedBy.get(categoryIdentity(r)) ?? null,
            },
          ]
        : [],
    ),
  ]

  return {
    hasWatchlist: ids.length > 0,
    watchedIds: ids,
    isLoading: enabled && (current.isLoading || previous.isLoading),
    isError: current.isError || previous.isError,
    rows,
    retry: () => {
      void current.refetch()
      void previous.refetch()
    },
  }
}
