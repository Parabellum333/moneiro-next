import { useEffect, useMemo } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import type { BoundedList } from '@/features/reconciliation/queryScope'
import type { PagedTransaction } from './transactionsPageService'
import {
  cursorAfter,
  listArchivedTransactionsPage,
  listTransactionCurrencies,
  listTransactionsPage,
} from './transactionsPageService'
import type { TransactionCursor } from './transactionsPageService'
import { TRANSACTIONS_PAGE_CONTRACT, TRANSACTIONS_PAGE_LIMIT } from './moneyContract'
import type { StructuralFilters } from './transactionFilters'

/**
 * Premium 1.0 Gate 9b-e-e-b — Money → Transactions, paginated by keyset.
 *
 * The key still starts with `'transactions'` on purpose. `useInvalidateFinance()`
 * already invalidates that prefix and TanStack matches by key PREFIX, so every
 * existing write — create, edit, archive, import, reconcile — reaches this
 * query without one new invalidation call, and none can be forgotten.
 *
 * Every filter is IN the key, so changing one is a different query that
 * naturally starts at page 1 — including the search term since Gate 9b-e-g.
 * That is exactly the behaviour wanted now that the term is applied by the
 * database: the previously loaded pages answered a different question, and
 * showing them under a new term would be showing stale results.
 *
 * The term reaching this hook is already DEBOUNCED by the container. Keying on
 * every keystroke would issue a request per character; keying on a settled
 * term issues one per search.
 */

export interface TransactionsPagination {
  /** Every loaded row, oldest page last, in the database's own order. */
  rows: PagedTransaction[]
  loadedCount: number
  hasNextPage: boolean
  /** The whole filtered set is loaded — only then may a total be stated. */
  endReached: boolean
  pageCount: number
  isLoading: boolean
  /** A FIRST-page failure: there is nothing to show. */
  isError: boolean
  /** A NEXT-page failure. The pages already loaded stay on screen. */
  isNextPageError: boolean
  isFetchingNextPage: boolean
  fetchNextPage: () => void
  /** Refetches the first page after an initial load failure. */
  retry?: () => void
}

export function transactionsPageQueryKey(
  householdId: string | undefined,
  filters: StructuralFilters,
  archived = false,
): unknown[] {
  return [
    'transactions',
    householdId,
    'page',
    TRANSACTIONS_PAGE_LIMIT,
    TRANSACTIONS_PAGE_CONTRACT,
    archived ? 'archived' : 'active',
    filters.accountId,
    filters.categoryId,
    filters.withoutCategory,
    filters.type,
    filters.currency,
    filters.from,
    filters.to,
    filters.search,
  ]
}

export function useTransactionsPage(
  filters: StructuralFilters,
  archived = false,
): TransactionsPagination {
  const household = useHousehold()
  const householdId = household.data
  const queryClient = useQueryClient()

  // Destructured so the memo depends on the eight VALUES rather than on the
  // `filters` object. The container rebuilds that object on every render, so
  // depending on its reference would produce a new query key each time and
  // reset the pagination on every unrelated re-render.
  const { accountId, categoryId, withoutCategory, type, currency, from, to, search } = filters

  const queryKey = useMemo(
    () =>
      transactionsPageQueryKey(householdId, {
        accountId,
        categoryId,
        withoutCategory,
        type,
        currency,
        from,
        to,
        search,
      }, archived),
    [householdId, accountId, categoryId, withoutCategory, type, currency, from, to, search, archived],
  )

  /**
   * Invalidation alone is NOT a reset for an infinite query — TanStack
   * refetches every loaded page, each with the cursor it was originally
   * fetched with. Those cursors go stale: `occurred_at` is editable, so an
   * edit can move a row across a page boundary and the refetched pages would
   * then overlap or skip. A create can do the same by inserting ahead of a
   * boundary.
   *
   * The contract is "reset to page 1 after any mutation", so this turns an
   * invalidation of the shared `['transactions']` prefix into a real reset of
   * exactly this query. `resetQueries` emits its own action type, so this
   * cannot feed itself, and the key equality check means no unrelated query is
   * ever reset.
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

  const query = useInfiniteQuery<
    BoundedList<PagedTransaction>,
    Error,
    unknown,
    unknown[],
    TransactionCursor | null
  >({
    queryKey,
    queryFn: ({ pageParam }) => archived
      ? listArchivedTransactionsPage(householdId!, pageParam ?? null)
      : listTransactionsPage(
          householdId!,
          { accountId, categoryId, withoutCategory, type, currency, from, to, search },
          pageParam ?? null,
        ),
    initialPageParam: null,
    // Derived from the LAST REAL ROW of the last page, never from a count and
    // never from the sentinel — `bounded()` has already dropped it. A page
    // without a sentinel is the end, so the next param is `undefined` and
    // TanStack reports `hasNextPage: false`.
    getNextPageParam: (lastPage) =>
      lastPage.isTruncated ? cursorAfter(lastPage.rows) : undefined,
    enabled: Boolean(householdId),
  })

  const pages = useMemo(
    () => (query.data as { pages?: BoundedList<PagedTransaction>[] } | undefined)?.pages ?? [],
    [query.data],
  )

  const rows = useMemo(() => {
    // Defensive de-duplication by id. The keyset is a total order and the RPC
    // cannot return a row twice, so this should never remove anything — but a
    // duplicate reaching the list would be a visible lie about the data, and
    // the first occurrence wins so the order stays deterministic.
    const seen = new Set<string>()
    const flat: PagedTransaction[] = []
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
    endReached: pages.length > 0 && !query.hasNextPage,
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
    retry: () => {
      void query.refetch()
    },
  } satisfies TransactionsPagination
}

/**
 * The authoritative currency options for the filter.
 *
 * Household-scoped and independent of which pages are loaded, so a currency
 * used only in old history is still offerable. The caller may fall back to the
 * account currencies while this is loading or if it fails — that fallback is a
 * UI convenience, not this list, and the two must not be confused.
 */
export function useTransactionCurrencies() {
  const household = useHousehold()
  const householdId = household.data
  return useQuery<string[]>({
    queryKey: ['transactions', householdId, 'currencies'],
    queryFn: () => listTransactionCurrencies(householdId!),
    enabled: Boolean(householdId),
    staleTime: 60_000,
  })
}
