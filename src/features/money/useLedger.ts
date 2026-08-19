import { useEffect, useMemo } from 'react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import type { BoundedList } from '@/features/reconciliation/queryScope'
import { cursorAfter, listAccountLedgerPage } from './ledgerService'
import type { LedgerCursor } from './ledgerService'
import { LEDGER_QUERY_LIMIT } from './ledgerContract'
import type { LedgerTransaction } from './ledgerModel'

/**
 * Premium 1.0 Gate 9b-e-b — the per-account ledger, paginated by keyset.
 *
 * The key still starts with `'transactions'` on purpose. `useInvalidateFinance()`
 * already invalidates that prefix and TanStack Query matches by key PREFIX, so
 * every existing write (create, edit, archive, transfer, import) resets this
 * ledger to its first page without a single new invalidation call — and none
 * can be forgotten. That reset is the approved answer to a mutable cursor:
 * `occurred_at` is editable, so a row can move between pages under the user,
 * and no local patch could re-position it honestly.
 *
 * `contractVersion` is in the key so a cache entry written by Gate 9b-d's
 * single-page hook can never be read back by this one.
 */
const CONTRACT_VERSION = 'keyset-v1'

export interface LedgerPagination {
  /** Every loaded row, oldest page first, in the database's own order. */
  rows: LedgerTransaction[]
  /** How many rows are loaded so far. */
  loadedCount: number
  /** True while more history exists beyond what is loaded. */
  hasNextPage: boolean
  /** The whole history is loaded — only then may a running balance be shown. */
  isComplete: boolean
  pageCount: number
  isLoading: boolean
  isError: boolean
  /** A NEXT-page failure. The pages already loaded stay on screen. */
  isNextPageError: boolean
  isFetchingNextPage: boolean
  fetchNextPage: () => void
}

export function useAccountLedger(accountId: string | undefined) {
  const household = useHousehold()
  const householdId = household.data
  const queryClient = useQueryClient()

  const queryKey = useMemo(
    () => [
      'transactions',
      householdId,
      'account-ledger',
      accountId,
      LEDGER_QUERY_LIMIT,
      CONTRACT_VERSION,
    ],
    [householdId, accountId],
  )

  /**
   * Invalidation alone is NOT a reset for an infinite query — TanStack
   * refetches every loaded page, each with the cursor it was originally
   * fetched with. Those cursors can be stale: `occurred_at` is editable, so an
   * edit can move a row across a page boundary and the refetched pages would
   * then overlap or skip.
   *
   * The approved contract is "reset to the first page after any mutation", so
   * this turns an invalidation of the shared `['transactions']` prefix into a
   * real reset of exactly this query. `resetQueries` emits its own action
   * type, so this cannot feed itself.
   */
  useEffect(() => {
    const serialised = JSON.stringify(queryKey)
    return queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated') return
      if (event.action.type !== 'invalidate') return
      if (JSON.stringify(event.query.queryKey) !== serialised) return
      void queryClient.resetQueries({ queryKey, exact: true })
    })
  }, [queryClient, queryKey])

  const query = useInfiniteQuery<BoundedList<LedgerTransaction>, Error, unknown, unknown[], LedgerCursor | null>({
    queryKey,
    queryFn: ({ pageParam }) =>
      listAccountLedgerPage(householdId!, accountId!, pageParam ?? null),
    initialPageParam: null,
    // Derived from the LAST REAL ROW of the last page, never from a count and
    // never from the sentinel — the sentinel is already dropped by `bounded()`.
    // A page without a sentinel is the end of the history, so the next param is
    // `undefined` and TanStack reports `hasNextPage: false`.
    getNextPageParam: (lastPage) =>
      lastPage.isTruncated ? cursorAfter(lastPage.rows) : undefined,
    enabled: Boolean(householdId) && Boolean(accountId),
  })

  // Memoised so the flattening below has a stable dependency: the `?? []`
  // fallback would otherwise be a fresh array on every render.
  const pages = useMemo(
    () => (query.data as { pages?: BoundedList<LedgerTransaction>[] } | undefined)?.pages ?? [],
    [query.data],
  )

  const rows = useMemo(() => {
    // Defensive de-duplication by id. The keyset is a total order and the RPC
    // cannot return a row twice, so this should never remove anything — but a
    // duplicate reaching the running-balance replay would corrupt a money
    // figure, and the first occurrence wins so the order stays deterministic.
    const seen = new Set<string>()
    const flat: LedgerTransaction[] = []
    for (const page of pages) {
      for (const row of page.rows) {
        if (seen.has(row.id)) continue
        seen.add(row.id)
        flat.push(row)
      }
    }
    return flat
  }, [pages])

  return {
    rows,
    loadedCount: rows.length,
    hasNextPage: query.hasNextPage,
    isComplete: pages.length > 0 && !query.hasNextPage,
    pageCount: pages.length,
    isLoading: query.isLoading || query.isPending,
    // A first-page failure is a section failure; a next-page failure is not,
    // and the two must never be rendered the same way.
    isError: query.isError && pages.length === 0,
    isNextPageError: query.isError && pages.length > 0,
    isFetchingNextPage: query.isFetchingNextPage,
    fetchNextPage: () => {
      void query.fetchNextPage()
    },
  } satisfies LedgerPagination
}
