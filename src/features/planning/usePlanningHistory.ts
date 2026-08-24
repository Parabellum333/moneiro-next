import { useEffect, useMemo } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import type { BoundedList } from '@/features/reconciliation/queryScope'
import { useHousehold } from '@/features/finance/useFinance'
import type {
  DebtRatePeriodView,
  GoalReserveEventView,
  SavingsInterestEventView,
  SavingsRatePeriodView,
} from './model'
import {
  dateCursorAfter,
  interestCursorAfter,
  listDebtRatePeriodsPage,
  listGoalReserveEventsPage,
  listSavingsInterestEventsPage,
  listSavingsRatePeriodsPage,
  reserveCursorAfter,
  summarizeGoalAccountReserves,
  summarizeSavingsInterest,
} from './planningHistoryService'
import type { DateCursor, EventCursor } from './planningHistory'
import {
  PLANNING_HISTORY_PAGE_CONTRACT,
  PLANNING_HISTORY_PAGE_LIMIT,
} from './planningHistory'

export interface PlanningHistoryPagination<T> {
  rows: T[]
  loadedCount: number
  hasNextPage: boolean
  endReached: boolean
  pageCount: number
  isLoading: boolean
  isError: boolean
  isNextPageError: boolean
  isFetchingNextPage: boolean
  fetchNextPage: () => void
  retry: () => void
}

function usePlanningPages<T extends { id: string }, C>(options: {
  prefix: string
  householdId: string | undefined
  parentId: string | undefined
  queryFn: (cursor: C | null) => Promise<BoundedList<T>>
  cursorAfter: (rows: T[]) => C | null
}): PlanningHistoryPagination<T> {
  const queryClient = useQueryClient()
  const queryKey = useMemo(() => [
    options.prefix,
    options.householdId,
    options.parentId,
    'page',
    PLANNING_HISTORY_PAGE_LIMIT,
    PLANNING_HISTORY_PAGE_CONTRACT,
  ], [options.prefix, options.householdId, options.parentId])

  useEffect(() => {
    const serialised = JSON.stringify(queryKey)
    return queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'invalidate') return
      if (JSON.stringify(event.query.queryKey) !== serialised) return
      void queryClient.resetQueries({ queryKey, exact: true })
    })
  }, [queryClient, queryKey])

  const query = useInfiniteQuery<BoundedList<T>, Error, unknown, unknown[], C | null>({
    queryKey,
    queryFn: ({ pageParam }) => options.queryFn((pageParam ?? null) as C | null),
    initialPageParam: null,
    getNextPageParam: (lastPage) =>
      lastPage.isTruncated ? options.cursorAfter(lastPage.rows) ?? undefined : undefined,
    enabled: Boolean(options.householdId) && Boolean(options.parentId),
  })

  const pages = useMemo(
    () => (query.data as { pages?: BoundedList<T>[] } | undefined)?.pages ?? [],
    [query.data],
  )
  const rows = useMemo(() => {
    const seen = new Set<string>()
    const result: T[] = []
    for (const page of pages) {
      for (const row of page.rows) {
        if (seen.has(row.id)) continue
        seen.add(row.id)
        result.push(row)
      }
    }
    return result
  }, [pages])

  return {
    rows,
    loadedCount: rows.length,
    hasNextPage: query.hasNextPage,
    endReached: pages.length > 0 && !query.hasNextPage,
    pageCount: pages.length,
    isLoading: query.isLoading || query.isPending,
    isError: query.isError && pages.length === 0,
    isNextPageError: query.isError && pages.length > 0,
    isFetchingNextPage: query.isFetchingNextPage,
    fetchNextPage: () => { void query.fetchNextPage() },
    retry: () => { void query.refetch() },
  }
}

export function useDebtRatePeriodsPage(debtDetailId: string | undefined) {
  const householdId = useHousehold().data
  return usePlanningPages<DebtRatePeriodView, DateCursor>({
    prefix: 'rate-periods', householdId, parentId: debtDetailId,
    queryFn: (cursor) => listDebtRatePeriodsPage(householdId!, debtDetailId!, cursor),
    cursorAfter: dateCursorAfter,
  })
}

export function useGoalReserveEventsPage(goalId: string | undefined) {
  const householdId = useHousehold().data
  return usePlanningPages<GoalReserveEventView, EventCursor>({
    prefix: 'reserve-events', householdId, parentId: goalId,
    queryFn: (cursor) => listGoalReserveEventsPage(householdId!, goalId!, cursor),
    cursorAfter: reserveCursorAfter,
  })
}

export function useSavingsInterestEventsPage(savingsAccountId: string | undefined) {
  const householdId = useHousehold().data
  return usePlanningPages<SavingsInterestEventView, EventCursor>({
    prefix: 'interest-events', householdId, parentId: savingsAccountId,
    queryFn: (cursor) => listSavingsInterestEventsPage(householdId!, savingsAccountId!, cursor),
    cursorAfter: interestCursorAfter,
  })
}

export function useSavingsRatePeriodsPage(savingsDetailId: string | undefined) {
  const householdId = useHousehold().data
  return usePlanningPages<SavingsRatePeriodView, DateCursor>({
    prefix: 'savings-rate-periods', householdId, parentId: savingsDetailId,
    queryFn: (cursor) => listSavingsRatePeriodsPage(householdId!, savingsDetailId!, cursor),
    cursorAfter: dateCursorAfter,
  })
}

export function useSavingsInterestTotals() {
  const householdId = useHousehold().data
  return useQuery({
    queryKey: ['interest-events', householdId, 'totals'],
    queryFn: () => summarizeSavingsInterest(householdId!),
    enabled: Boolean(householdId),
  })
}

export function useGoalAccountReserveTotals() {
  const householdId = useHousehold().data
  return useQuery({
    queryKey: ['reserve-events', householdId, 'goal-account-totals'],
    queryFn: () => summarizeGoalAccountReserves(householdId!),
    enabled: Boolean(householdId),
  })
}
