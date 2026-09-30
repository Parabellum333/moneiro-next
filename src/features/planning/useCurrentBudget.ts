import { useProfile } from '@/features/profile/useProfile'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { useBudgetPeriods, useBudgetProgress } from './usePlanning'
import type { BudgetPeriodView, BudgetProgressView } from './model'

export interface CurrentBudget {
  isLoading: boolean
  isError: boolean
  /** This month's active budget in the base currency, or undefined. */
  period: BudgetPeriodView | undefined
  rows: BudgetProgressView[]
  refetch: () => void
}

/**
 * Track C — the current month's active budget in the household base currency
 * and its progress rows, shared by the spending pace and the budget alerts so
 * both read the same period through the same cached queries.
 */
export function useCurrentBudget(): CurrentBudget {
  const profile = useProfile()
  const today = useProfileToday()
  const base = profile.data?.base_currency ?? null
  const periods = useBudgetPeriods()
  const period = (periods.data ?? []).find(
    (p) => p.status === 'active' && p.month.slice(0, 7) === today.slice(0, 7) && p.currency === base,
  )
  const progress = useBudgetProgress(period?.id)
  return {
    isLoading: periods.isLoading || (Boolean(period) && progress.isLoading),
    isError: periods.isError || progress.isError,
    period,
    rows: period ? (progress.data ?? []).filter((r) => r.currency === base) : [],
    refetch: () => {
      void periods.refetch()
      void progress.refetch()
    },
  }
}
