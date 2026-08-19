import { useQuery } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import { listAccountLedger } from './ledgerService'
import { LEDGER_QUERY_LIMIT } from './ledgerContract'

/**
 * Premium 1.0 Gate 9b-d-a — the per-account ledger query.
 *
 * The key starts with `'transactions'` on purpose. `useInvalidateFinance()`
 * already invalidates `['transactions']`, and TanStack Query matches by key
 * PREFIX — so every existing write (create, edit, archive, transfer, import)
 * refreshes this ledger without a single new invalidation call, and none can
 * be forgotten. `householdId` and `accountId` follow, so two accounts never
 * share a cache entry and a household switch cannot serve stale rows.
 *
 * Disabled until both ids exist: a query that runs with `undefined` would
 * either throw or, worse, read unscoped.
 */
export function useAccountLedger(accountId: string | undefined) {
  const household = useHousehold()
  const householdId = household.data
  return useQuery({
    queryKey: ['transactions', householdId, 'account-ledger', accountId, LEDGER_QUERY_LIMIT],
    queryFn: () => listAccountLedger(householdId!, accountId!),
    enabled: Boolean(householdId) && Boolean(accountId),
  })
}
