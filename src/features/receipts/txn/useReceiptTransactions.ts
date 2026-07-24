import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import {
  archiveReceipt,
  getReceipt,
  listReceiptAudit,
  listReceiptItems,
  listReceipts,
  recordReceiptExpense,
  restoreReceipt,
  updateReceiptExpense,
} from './receiptTransactionService'
import type { RecordReceiptInput, UpdateReceiptInput } from './receiptTransactionService'

/**
 * Etapa 4C — React-Query hooks for verified receipts. Every write invalidates the
 * finance queries a new/reversed expense touches (accounts, transactions,
 * balances) plus the receipt lists.
 */

export function useReceipts(includeArchived = false) {
  const household = useHousehold()
  const householdId = household.data
  return useQuery({
    queryKey: ['receipts', householdId, includeArchived],
    queryFn: () => listReceipts(householdId!, includeArchived),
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
  return useQuery({
    queryKey: ['receipt-audit', receiptId],
    queryFn: () => listReceiptAudit(receiptId!),
    enabled: Boolean(receiptId),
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
