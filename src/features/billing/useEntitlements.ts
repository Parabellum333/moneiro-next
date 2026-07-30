import { useQuery } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import { getHouseholdEntitlements } from './entitlementsService'

/**
 * Etapa 6A.3b — the household's Free/Pro entitlements. The query key includes
 * `householdId`, so switching households (or the household query itself not
 * having resolved yet) can never surface a different household's cached
 * plan — and AuthProvider's existing `queryClient.clear()` on SIGNED_OUT /
 * a real user switch (Security Gate 5S.5a) already empties this cache too,
 * on top of the key already being household-scoped.
 *
 * `refetchOnWindowFocus` is deliberately turned back on here (the app-wide
 * default is off) — a plan can change from outside this tab (another device,
 * and eventually a completed checkout/portal visit), so returning to the app
 * should pick that up rather than show a stale plan indefinitely. `staleTime`
 * stays finite for the same reason.
 */
export function useEntitlements() {
  const household = useHousehold()
  const householdId = household.data
  return useQuery({
    queryKey: ['entitlements', householdId],
    queryFn: () => getHouseholdEntitlements(householdId!),
    enabled: Boolean(householdId),
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  })
}
