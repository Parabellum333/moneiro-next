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
  getImport,
  ignoreLine,
  importsWithHash,
  listAccountFingerprints,
  listAudit,
  listImportLineCounts,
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
import type { LineScope } from './reconciliationService'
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

/**
 * Gate 9b-a — every read below is SCOPED and BOUNDED.
 *
 * Two rules hold for all of them:
 *
 *  1. **The scope is part of the query key.** Two different scopes are two
 *     different cached results; without this a page scoped to account A would
 *     be served account B's rows.
 *  2. **A required scope gates `enabled`.** A hook whose scope has not resolved
 *     yet does not fire a household-wide query "in the meantime" — it stays
 *     idle. That is the whole point of the gate: no query may fall back to the
 *     unbounded shape it is replacing.
 *
 * The invalidation keys are unchanged: `invalidateQueries` matches by key
 * PREFIX, so `['statement-lines']` still invalidates every scoped variant.
 */

/** Statement imports — household-wide, or the imports of one account. */
export function useStatementImports(accountId?: string | null) {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['statement-imports', id, accountId ?? null],
    queryFn: () => listImports(id!, accountId ?? undefined),
    enabled: Boolean(id),
  })
}

/** One import, by id — never found by scanning the capped list. */
export function useStatementImport(importId: string | null | undefined) {
  return useQuery({
    queryKey: ['statement-imports', 'one', importId ?? null],
    queryFn: () => getImport(importId!),
    enabled: Boolean(importId),
  })
}

/** Statement lines of one import and/or one account. Idle until it has a scope. */
export function useStatementLines(scope: LineScope) {
  const household = useHousehold()
  const id = household.data
  const scoped = Boolean(scope.importId || scope.accountId)
  return useQuery({
    queryKey: ['statement-lines', id, scope.importId ?? null, scope.accountId ?? null],
    queryFn: () => listLines(id!, scope),
    enabled: Boolean(id) && scoped,
  })
}

/** Matches of one account. Idle until the account is known. */
export function useStatementMatches(accountId: string | null | undefined) {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['statement-matches', id, accountId ?? null],
    queryFn: () => listMatches(id!, accountId!),
    enabled: Boolean(id && accountId),
  })
}

/** Matching candidates of one account. Idle until the account is known. */
export function useTransactionEffects(accountId: string | null | undefined) {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['transaction-effects', id, accountId ?? null],
    queryFn: () => listTransactionEffects(id!, accountId!),
    enabled: Boolean(id && accountId),
  })
}

/** Reconciliations — household-wide, or those of one account. */
export function useReconciliations(accountId?: string | null) {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['reconciliations', id, accountId ?? null],
    queryFn: () => listReconciliations(id!, accountId ?? undefined),
    enabled: Boolean(id),
  })
}

/** Snapshotted reconciliation items — household-wide, or those of one account. */
export function useReconciliationItems(accountId?: string | null) {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['reconciliation-items', id, accountId ?? null],
    queryFn: () => listReconciliationItems(id!, accountId ?? undefined),
    enabled: Boolean(id),
  })
}

/**
 * The audit trail of specific reconciliations.
 *
 * `undefined` means "the household trail"; an EMPTY ARRAY means "no
 * reconciliations to show a trail for" and resolves to an empty result without
 * a request — the same thing the client-side filter produced.
 */
export function useReconciliationAudit(reconciliationIds?: string[]) {
  const household = useHousehold()
  const id = household.data
  const key = reconciliationIds ? [...reconciliationIds].sort().join(',') : null
  return useQuery({
    queryKey: ['reconciliation-audit', id, key],
    queryFn: () => listAudit(id!, reconciliationIds),
    enabled: Boolean(id),
  })
}

/** The dedup fingerprints already stored for one account. */
export function useAccountFingerprints(accountId: string | null | undefined) {
  const household = useHousehold()
  const id = household.data
  return useQuery({
    queryKey: ['statement-lines', 'fingerprints', id, accountId ?? null],
    queryFn: () => listAccountFingerprints(id!, accountId!),
    enabled: Boolean(id && accountId),
  })
}

/** The line-count scan for the imports currently listed. */
export function useImportLineCounts(importIds: string[]) {
  const household = useHousehold()
  const id = household.data
  const key = [...importIds].sort().join(',')
  return useQuery({
    queryKey: ['statement-lines', 'counts', id, key],
    queryFn: () => listImportLineCounts(id!, importIds),
    enabled: Boolean(id),
  })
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
