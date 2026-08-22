import { useEffect, useMemo } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import type { BoundedList } from '@/features/reconciliation/queryScope'
import type { DebtPaymentView } from './model'
import {
  cursorAfter,
  listDebtPaymentsPage,
  summarizeDebtPayments,
} from './debtPaymentsPageService'
import type { DebtPaymentCursor, DebtPaymentTotals } from './debtPaymentsPageService'
import { DEBT_PAYMENTS_PAGE_CONTRACT, DEBT_PAYMENTS_PAGE_LIMIT } from './debtPagination'

/**
 * Premium 1.0 Gate 10-b — one debt's payment history, paginated by keyset.
 *
 * The key still starts with `'debt-payments'` on purpose. `usePlanningInvalidate()`
 * already invalidates that prefix and TanStack matches by key PREFIX, so every
 * existing write — record a payment, record a card charge, reverse a payment,
 * archive a debt — reaches these queries without one new invalidation call, and
 * none can be forgotten.
 *
 * The debt account is IN the key, so each debt is its own query. That is the
 * whole point of the change: the old hook read the household's entire payment
 * history into one cache entry and every debt card sliced it in the browser.
 */

export interface DebtPaymentsPagination {
  /** Every loaded payment, oldest page last, in the database's own order. */
  rows: DebtPaymentView[]
  loadedCount: number
  hasNextPage: boolean
  /** The whole history is loaded — only then may a total be stated FROM IT. */
  endReached: boolean
  pageCount: number
  isLoading: boolean
  /** A FIRST-page failure: there is nothing to show. */
  isError: boolean
  /** A NEXT-page failure. The pages already loaded stay on screen. */
  isNextPageError: boolean
  isFetchingNextPage: boolean
  fetchNextPage: () => void
  /** Retries the FIRST page after `isError`. Not the same as fetching more. */
  retry: () => void
}

export function debtPaymentsPageQueryKey(
  householdId: string | undefined,
  debtAccountId: string | undefined,
  includeArchived = false,
): unknown[] {
  return [
    'debt-payments',
    householdId,
    debtAccountId,
    'page',
    DEBT_PAYMENTS_PAGE_LIMIT,
    DEBT_PAYMENTS_PAGE_CONTRACT,
    // Gate 11-b — IN the key. Showing reversed payments is a different
    // question, so it is a different cached answer; without this, toggling it
    // would show the previous answer under the new label.
    includeArchived,
  ]
}

export function useDebtPaymentsPage(
  debtAccountId: string | undefined,
  includeArchived = false,
): DebtPaymentsPagination {
  const household = useHousehold()
  const householdId = household.data
  const queryClient = useQueryClient()

  const queryKey = useMemo(
    () => debtPaymentsPageQueryKey(householdId, debtAccountId, includeArchived),
    [householdId, debtAccountId, includeArchived],
  )

  /**
   * Invalidation alone is NOT a reset for an infinite query — TanStack
   * refetches every loaded page, each with the cursor it was originally
   * fetched with. Those cursors go stale the moment a payment is recorded or
   * reversed: a new payment ahead of a boundary shifts every later page, and
   * the refetched pages then overlap or skip.
   *
   * So this turns an invalidation of the shared `['debt-payments']` prefix
   * into a real reset of exactly this query. `resetQueries` emits its own
   * action type, so this cannot feed itself, and the key equality check means
   * no unrelated query — not even another debt's — is ever reset.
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
    BoundedList<DebtPaymentView>,
    Error,
    unknown,
    unknown[],
    DebtPaymentCursor | null
  >({
    queryKey,
    queryFn: ({ pageParam }) =>
      listDebtPaymentsPage(
        householdId!, debtAccountId!, pageParam ?? null,
        DEBT_PAYMENTS_PAGE_LIMIT, includeArchived,
      ),
    initialPageParam: null,
    // Derived from the LAST REAL ROW of the last page, never from a count and
    // never from the sentinel — `bounded()` has already dropped it. A page
    // without a sentinel is the end, so the next param is `undefined` and
    // TanStack reports `hasNextPage: false`.
    getNextPageParam: (lastPage) =>
      lastPage.isTruncated ? cursorAfter(lastPage.rows) : undefined,
    enabled: Boolean(householdId) && Boolean(debtAccountId),
  })

  const pages = useMemo(
    () => (query.data as { pages?: BoundedList<DebtPaymentView>[] } | undefined)?.pages ?? [],
    [query.data],
  )

  const rows = useMemo(() => {
    // Defensive de-duplication by id. The keyset is a total order and the RPC
    // cannot return a row twice, so this should never remove anything — but a
    // duplicate reaching the list would be a visible lie about the history,
    // and the first occurrence wins so the order stays deterministic.
    const seen = new Set<string>()
    const flat: DebtPaymentView[] = []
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
  } satisfies DebtPaymentsPagination
}

/**
 * What has actually been paid on one debt — from the database, over the whole
 * history.
 *
 * Deliberately NOT derived from `useDebtPaymentsPage`. The contract page states
 * these as fact and feeds the fulfilled-instalment count into the amortization
 * schedule, so a figure summed from twenty loaded rows would be a wrong number
 * presented with complete confidence. That is the defect pagination would have
 * introduced, and this is what prevents it.
 */
export function useDebtPaymentTotals(debtAccountId: string | undefined) {
  const household = useHousehold()
  const householdId = household.data
  return useQuery<DebtPaymentTotals>({
    queryKey: ['debt-payments', householdId, debtAccountId, 'totals'],
    queryFn: () => summarizeDebtPayments(householdId!, debtAccountId!),
    enabled: Boolean(householdId) && Boolean(debtAccountId),
  })
}
