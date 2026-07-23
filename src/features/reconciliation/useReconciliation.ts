import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHousehold } from '@/features/finance/useFinance'
import {
  addLines,
  completeReconciliation,
  confirmAllocations,
  confirmMatch,
  createAdjustment,
  createImport,
  createReconciliation,
  createTransactionFromLine,
  ignoreLine,
  importsWithHash,
  listAudit,
  listImports,
  listLines,
  listMatches,
  listReconciliationItems,
  listReconciliations,
  listTransactionEffects,
  proposeMatch,
  reopenReconciliation,
  restoreLine,
  unconfirmMatch,
} from './reconciliationService'
import type {
  AdjustmentInput,
  AllocationInput,
  CreateFromLineInput,
  CreateImportInput,
  CreateReconciliationInput,
  ProposeMatchInput,
  StatementLineInput,
} from './reconciliationService'

/** Invalidates the reconciliation queries plus the finance queries a write can
 *  change (a completion clears transactions and moves balances). */
function useReconInvalidate() {
  const queryClient = useQueryClient()
  return () => {
    for (const key of [
      'statement-imports',
      'statement-lines',
      'statement-matches',
      'transaction-effects',
      'reconciliations',
      'reconciliation-items',
      'reconciliation-audit',
      'transactions',
      'accounts',
    ]) {
      void queryClient.invalidateQueries({ queryKey: [key] })
    }
  }
}

export function useStatementImports() {
  const household = useHousehold()
  const id = household.data
  return useQuery({ queryKey: ['statement-imports', id], queryFn: () => listImports(id!), enabled: Boolean(id) })
}

export function useStatementLines() {
  const household = useHousehold()
  const id = household.data
  return useQuery({ queryKey: ['statement-lines', id], queryFn: () => listLines(id!), enabled: Boolean(id) })
}

export function useStatementMatches() {
  const household = useHousehold()
  const id = household.data
  return useQuery({ queryKey: ['statement-matches', id], queryFn: () => listMatches(id!), enabled: Boolean(id) })
}

export function useTransactionEffects() {
  const household = useHousehold()
  const id = household.data
  return useQuery({ queryKey: ['transaction-effects', id], queryFn: () => listTransactionEffects(id!), enabled: Boolean(id) })
}

export function useReconciliations() {
  const household = useHousehold()
  const id = household.data
  return useQuery({ queryKey: ['reconciliations', id], queryFn: () => listReconciliations(id!), enabled: Boolean(id) })
}

export function useReconciliationItems() {
  const household = useHousehold()
  const id = household.data
  return useQuery({ queryKey: ['reconciliation-items', id], queryFn: () => listReconciliationItems(id!), enabled: Boolean(id) })
}

export function useReconciliationAudit() {
  const household = useHousehold()
  const id = household.data
  return useQuery({ queryKey: ['reconciliation-audit', id], queryFn: () => listAudit(id!), enabled: Boolean(id) })
}

/** One-off check for a repeat import (same file hash) — not cached. */
export function useImportsWithHash(accountId: string | null, fileHash: string | null) {
  return useQuery({
    queryKey: ['imports-with-hash', accountId, fileHash],
    queryFn: () => importsWithHash(accountId!, fileHash!),
    enabled: Boolean(accountId && fileHash),
  })
}

export function useCreateImport() {
  const invalidate = useReconInvalidate()
  return useMutation({ mutationFn: (input: CreateImportInput) => createImport(input), onSuccess: invalidate })
}

export function useAddLines() {
  const invalidate = useReconInvalidate()
  return useMutation({ mutationFn: (lines: StatementLineInput[]) => addLines(lines), onSuccess: invalidate })
}

export function useProposeMatch() {
  const invalidate = useReconInvalidate()
  return useMutation({ mutationFn: (input: ProposeMatchInput) => proposeMatch(input), onSuccess: invalidate })
}

export function useConfirmMatch() {
  const invalidate = useReconInvalidate()
  return useMutation({ mutationFn: (matchId: string) => confirmMatch(matchId), onSuccess: invalidate })
}

export function useUnconfirmMatch() {
  const invalidate = useReconInvalidate()
  return useMutation({ mutationFn: (matchId: string) => unconfirmMatch(matchId), onSuccess: invalidate })
}

export function useConfirmAllocations() {
  const invalidate = useReconInvalidate()
  return useMutation({
    mutationFn: ({ lineId, allocations, clientRequestId }: { lineId: string; allocations: AllocationInput[]; clientRequestId: string }) =>
      confirmAllocations(lineId, allocations, clientRequestId),
    onSuccess: invalidate,
  })
}

export function useIgnoreLine() {
  const invalidate = useReconInvalidate()
  return useMutation({
    mutationFn: ({ lineId, reason }: { lineId: string; reason: string }) => ignoreLine(lineId, reason),
    onSuccess: invalidate,
  })
}

export function useRestoreLine() {
  const invalidate = useReconInvalidate()
  return useMutation({ mutationFn: (lineId: string) => restoreLine(lineId), onSuccess: invalidate })
}

export function useCreateReconciliation() {
  const invalidate = useReconInvalidate()
  return useMutation({ mutationFn: (input: CreateReconciliationInput) => createReconciliation(input), onSuccess: invalidate })
}

export function useCompleteReconciliation() {
  const invalidate = useReconInvalidate()
  return useMutation({ mutationFn: (id: string) => completeReconciliation(id), onSuccess: invalidate })
}

export function useReopenReconciliation() {
  const invalidate = useReconInvalidate()
  return useMutation({ mutationFn: (id: string) => reopenReconciliation(id), onSuccess: invalidate })
}

export function useCreateAdjustment() {
  const invalidate = useReconInvalidate()
  return useMutation({ mutationFn: (input: AdjustmentInput) => createAdjustment(input), onSuccess: invalidate })
}

export function useCreateTransactionFromLine() {
  const invalidate = useReconInvalidate()
  return useMutation({ mutationFn: (input: CreateFromLineInput) => createTransactionFromLine(input), onSuccess: invalidate })
}
