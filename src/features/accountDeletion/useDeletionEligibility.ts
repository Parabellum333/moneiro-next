import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/features/auth/AuthProvider'
import { getDeletionEligibility } from './deletionEligibilityService'

/**
 * Etapa 7C.2a — the caller's own account-deletion eligibility. Unlike
 * useEntitlements/useHouseholdRole, this deliberately does NOT key or gate
 * on `householdId` client-side — the Edge Function derives the household
 * entirely server-side from the JWT, so there is nothing else to pass.
 * Keyed on the caller's own user id anyway (defense in depth, same
 * cache-isolation reasoning useEntitlements documents for Security Gate
 * 5S.5a — AuthProvider already clears the whole query cache on sign-out/
 * user switch, this is a second, independent guard against a stale read
 * ever being served across two different signed-in users in the same tab).
 */
export function useDeletionEligibility() {
  const { user } = useAuth()
  const userId = user?.id
  return useQuery({
    queryKey: ['deletion-eligibility', userId],
    queryFn: getDeletionEligibility,
    enabled: Boolean(userId),
    staleTime: 60_000,
  })
}
