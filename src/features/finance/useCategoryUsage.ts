import { useQuery } from '@tanstack/react-query'
import { useProfileToday } from '@/features/profile/useProfileToday'
import { getSpendingByCategory } from '@/features/reports/reportService'
import { addDays } from '@/features/planning/safeToSpend'
import { useHousehold } from './useFinance'
import { USAGE_WINDOW_DAYS, usageFromReport } from './categoryUsage'

/**
 * Track C, CI-C13 — how often each category was used in the last 90 days,
 * read from the household's own ledger through the Reports category contract.
 */
export function useCategoryUsage() {
  const household = useHousehold()
  const today = useProfileToday()
  const from = addDays(today, -USAGE_WINDOW_DAYS)
  return useQuery({
    queryKey: ['category-usage', household.data, from, today],
    queryFn: async () =>
      usageFromReport(
        await getSpendingByCategory({ householdId: household.data!, dateFrom: from, dateTo: today }),
      ),
    enabled: Boolean(household.data),
    staleTime: 10 * 60_000,
  })
}
