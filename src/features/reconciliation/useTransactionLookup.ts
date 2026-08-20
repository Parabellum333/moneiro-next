import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import type { PagedTransaction } from '@/features/money/transactionsPageService'
import { getTransactionsByIds } from './transactionLookupService'

/**
 * Premium 1.0 Gate 9b-e-e-b — the reconciliation enrichment lookup
 * (finding F-9b-e-e-2).
 *
 * Deliberately NOT `useTransactions()`. That query is household-wide and
 * capped at 100 newest rows, while the effects it enriches are account-scoped
 * and bounded at 1000 — so any transaction older than the newest hundred was
 * joined against nothing and lost its merchant and description.
 *
 * The ids come from data that is already loaded and already bounded, so this
 * asks for exactly those and nothing else. Sorted before they enter the query
 * key: the same set of ids in a different order is the same request, and must
 * not become a second cache entry and a second round trip.
 *
 * The key sits under the shared `'transactions'` prefix, so the existing
 * finance invalidation refreshes it after any write, exactly like every other
 * transaction read in the app.
 */
export function useTransactionLookup(ids: readonly string[]) {
  const household = useHousehold()
  const householdId = household.data

  const stableIds = useMemo(() => [...new Set(ids)].sort(), [ids])

  const query = useQuery<PagedTransaction[]>({
    queryKey: ['transactions', householdId, 'by-ids', stableIds],
    queryFn: () => getTransactionsByIds(householdId!, stableIds),
    enabled: Boolean(householdId) && stableIds.length > 0,
    staleTime: 30_000,
  })

  const byId = useMemo(() => {
    const map = new Map<string, PagedTransaction>()
    for (const row of query.data ?? []) map.set(row.id, row)
    return map
  }, [query.data])

  return {
    /** Every requested transaction that exists and belongs to the household. */
    transactions: query.data ?? [],
    byId,
    isLoading: stableIds.length > 0 && query.isPending,
    isError: query.isError,
  }
}
