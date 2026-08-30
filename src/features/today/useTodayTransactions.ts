import { useQuery } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import { RECENT_TRANSACTIONS_LIMIT } from './todayModel'
import { listRecentTransactions } from './todayTransactionsService'
import type { RecentTransactions } from './todayTransactionsService'

/**
 * Premium 1.0 Gate 9b-e-f-b — Today's recent transactions.
 *
 * A plain `useQuery`, NOT `useInfiniteQuery`. Today is a fixed summary of six
 * rows: there is no cursor, no page list, no "load more" and no infinite
 * scroll, so none of the machinery `useTransactionsPage()` exists for applies
 * here. Reusing that hook would have loaded and cached pages this surface can
 * never display.
 *
 * The key still starts with `'transactions'` on purpose. `useInvalidateFinance()`
 * already invalidates that prefix after every create, edit, archive, import and
 * reconcile, and TanStack matches by key PREFIX — so this query refetches after
 * a write without one new invalidation call, and none can be forgotten.
 *
 * Unlike Money's paginated query, invalidation here IS a correct refresh:
 * there are no accumulated pages whose cursors could go stale, so there is
 * nothing to reset. One page, refetched from the start, every time.
 */

/**
 * `'today-recent'` and the limit are both in the key, so this entry can never
 * collide with Money's (`['transactions', id, 'page', 100, …]`) or be served
 * a cached value written under a different bound.
 */
export function todayRecentQueryKey(householdId: string | undefined): unknown[] {
  return ['transactions', householdId, 'today-recent', RECENT_TRANSACTIONS_LIMIT]
}

export interface TodayRecentQuery extends RecentTransactions {
  isLoading: boolean
  isError: boolean
  hasStaleError: boolean
  retry: () => void
}

export function useTodayTransactions(): TodayRecentQuery {
  const household = useHousehold()
  const householdId = household.data

  const query = useQuery<RecentTransactions>({
    // `householdId` is part of the key, so switching household is a different
    // cache entry rather than a refetch of this one. Nothing here sets
    // `placeholderData`, so the new household renders its loading state — the
    // previous household's rows are never shown under the new one's name.
    queryKey: todayRecentQueryKey(householdId),
    queryFn: () => listRecentTransactions(householdId!),
    enabled: Boolean(householdId),
  })

  return {
    items: query.data?.items ?? [],
    // Never `items.length === limit`: a household with exactly six
    // transactions has no more history, and saying it does would be a lie the
    // user cannot check.
    hasMore: query.data?.hasMore ?? false,
    // A query held back by a missing household is still pending, not empty —
    // the same treatment the accounts query gets one level up.
    isLoading: query.isLoading || query.isPending,
    isError: query.isError && query.data === undefined,
    hasStaleError: query.isError && query.data !== undefined,
    retry: () => {
      void query.refetch()
    },
  }
}
