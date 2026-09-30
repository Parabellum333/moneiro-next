import { useQuery } from '@tanstack/react-query'
import { sumAmounts } from '@/features/finance/money'
import { useHousehold } from '@/features/finance/useFinance'
import { useProfile } from '@/features/profile/useProfile'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { getCashFlowDaily } from '@/features/reports/reportService'
import { useCurrentBudget } from './useCurrentBudget'
import { computeSpendingPace, paceRangeStart } from './spendingPace'
import type { SpendingPace } from './spendingPace'

export interface SpendingPaceState {
  isLoading: boolean
  isError: boolean
  pace: SpendingPace | undefined
  retry: () => void
}

/**
 * Track C, CI-A6 — the current month's spending pace in the household base
 * currency, read through the existing Reports daily contract (previous
 * month's first day through today, well inside its 366-day bound). The
 * budget line appears only when this month has an active budget in the same
 * currency.
 */
export function useSpendingPace(): SpendingPaceState {
  const household = useHousehold()
  const profile = useProfile()
  const today = useProfileToday()
  const base = profile.data?.base_currency ?? null
  const from = paceRangeStart(today)

  const daily = useQuery({
    queryKey: ['spending-pace', household.data, base, from, today],
    queryFn: () =>
      getCashFlowDaily({
        householdId: household.data!,
        dateFrom: from,
        dateTo: today,
        currencies: [base!],
      }),
    enabled: Boolean(household.data && base),
  })

  const budget = useCurrentBudget()
  const budgetPlanned =
    budget.period && budget.rows.length > 0 ? sumAmounts(budget.rows.map((r) => r.planned)) : null

  const pace =
    base && daily.data
      ? computeSpendingPace({ today, currency: base, rows: daily.data, budgetPlanned })
      : undefined

  return {
    isLoading: !base || daily.isLoading || budget.isLoading,
    isError: household.isError || profile.isError || daily.isError,
    pace,
    retry: () => {
      void daily.refetch()
      budget.refetch()
    },
  }
}
