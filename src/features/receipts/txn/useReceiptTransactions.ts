import { useMemo } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { BoundedList } from '@/features/reconciliation/queryScope'
import { useHousehold } from '@/features/finance/useFinance'
import {
  archiveReceipt,
  getReceipt,
  listReceiptAuditPage,
  listReceiptItems,
  listReceiptsPage,
  receiptAuditCursorAfter,
  receiptCursorAfter,
  recordReceiptExpense,
  restoreReceipt,
  updateReceiptExpense,
} from './receiptTransactionService'
import type {
  ReceiptAuditCursor,
  ReceiptAuditView,
  ReceiptCursor,
  ReceiptView,
  RecordReceiptInput,
  UpdateReceiptInput,
} from './receiptTransactionService'

/**
 * Etapa 4C — React-Query hooks for verified receipts. Every write invalidates the
 * finance queries a new/reversed expense touches (accounts, transactions,
 * balances) plus the receipt lists.
 */

export interface ReceiptPages<T> {
  rows: T[]
  loadedCount: number
  hasNextPage: boolean
  endReached: boolean
  isLoading: boolean
  isError: boolean
  isNextPageError: boolean
  isFetchingNextPage: boolean
  fetchNextPage: () => void
  retry: () => void
}

function useReceiptPages<T extends { id: string }, C>(options: {
  queryKey: unknown[]
  enabled: boolean
  queryFn: (cursor: C | null) => Promise<BoundedList<T>>
  cursorAfter: (rows: T[]) => C | null
}): ReceiptPages<T> {
  const query = useInfiniteQuery<BoundedList<T>, Error, unknown, unknown[], C | null>({
    queryKey: options.queryKey,
    queryFn: ({ pageParam }) => options.queryFn((pageParam ?? null) as C | null),
    initialPageParam: null,
    getNextPageParam: (lastPage) =>
      lastPage.isTruncated ? options.cursorAfter(lastPage.rows) ?? undefined : undefined,
    enabled: options.enabled,
  })
  const pages = useMemo(
    () => (query.data as { pages?: BoundedList<T>[] } | undefined)?.pages ?? [],
    [query.data],
  )
  const rows = useMemo(() => {
    const seen = new Set<string>()
    return pages.flatMap((page) => page.rows).filter((row) => {
      if (seen.has(row.id)) return false
      seen.add(row.id)
      return true
    })
  }, [pages])

  return {
    rows,
    loadedCount: rows.length,
    hasNextPage: query.hasNextPage,
    endReached: pages.length > 0 && !query.hasNextPage,
    isLoading: query.isLoading || query.isPending,
    isError: query.isError && pages.length === 0,
    isNextPageError: query.isError && pages.length > 0,
    isFetchingNextPage: query.isFetchingNextPage,
    fetchNextPage: () => { void query.fetchNextPage() },
    retry: () => { void query.refetch() },
  }
}

export function useReceipts(includeArchived = false) {
  const household = useHousehold()
  const householdId = household.data
  return useReceiptPages<ReceiptView, ReceiptCursor>({
    queryKey: ['receipts', householdId, includeArchived, 'bounded'],
    queryFn: (cursor) => listReceiptsPage(householdId!, includeArchived, cursor),
    cursorAfter: receiptCursorAfter,
    enabled: Boolean(householdId),
  })
}

export function useReceipt(receiptId: string | null) {
  return useQuery({
    queryKey: ['receipt', receiptId],
    queryFn: () => getReceipt(receiptId!),
    enabled: Boolean(receiptId),
  })
}

export function useReceiptItems(receiptId: string | null) {
  return useQuery({
    queryKey: ['receipt-items', receiptId],
    queryFn: () => listReceiptItems(receiptId!),
    enabled: Boolean(receiptId),
  })
}

export function useReceiptAudit(receiptId: string | null) {
  const householdId = useHousehold().data
  return useReceiptPages<ReceiptAuditView, ReceiptAuditCursor>({
    queryKey: ['receipt-audit', householdId, receiptId, 'bounded'],
    queryFn: (cursor) => listReceiptAuditPage(householdId!, receiptId!, cursor),
    cursorAfter: receiptAuditCursorAfter,
    enabled: Boolean(householdId) && Boolean(receiptId),
  })
}

function useInvalidateReceipts() {
  const queryClient = useQueryClient()
  return () => {
    for (const key of ['receipts', 'receipt', 'receipt-items', 'receipt-audit', 'accounts', 'transactions', 'balances']) {
      void queryClient.invalidateQueries({ queryKey: [key] })
    }
  }
}

export function useRecordReceiptExpense() {
  const invalidate = useInvalidateReceipts()
  return useMutation({
    mutationFn: (input: RecordReceiptInput) => recordReceiptExpense(input),
    onSuccess: invalidate,
  })
}

export function useUpdateReceiptExpense() {
  const invalidate = useInvalidateReceipts()
  return useMutation({
    mutationFn: (input: UpdateReceiptInput) => updateReceiptExpense(input),
    onSuccess: invalidate,
  })
}

export function useArchiveReceipt() {
  const invalidate = useInvalidateReceipts()
  return useMutation({
    mutationFn: (receiptId: string) => archiveReceipt(receiptId),
    onSuccess: invalidate,
  })
}

export function useRestoreReceipt() {
  const invalidate = useInvalidateReceipts()
  return useMutation({
    mutationFn: (receiptId: string) => restoreReceipt(receiptId),
    onSuccess: invalidate,
  })
}
