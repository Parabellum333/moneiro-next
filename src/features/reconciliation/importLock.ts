import type { AccountReconciliationRow, ReconciliationItemRow } from '@/lib/supabase/database.types'

/**
 * Precise read-only computation for a statement import (F5).
 *
 * The database is the final authority; this only drives the UI so users see why
 * something is locked without attempting an edit the RPC would reject anyway.
 *
 * Rules:
 *  - The WHOLE import is read-only only when its OWN linked reconciliation is
 *    completed. A completed manual reconciliation (import_id NULL) never locks
 *    an unrelated import.
 *  - Otherwise only the individual lines whose reconciled effect is snapshotted
 *    by a completed reconciliation's (non-archived) items are locked.
 *  - Reopening a reconciliation archives its items and flips it out of
 *    'completed', so both forms of lock are released.
 */
export interface ImportLock {
  /** True when the import as a whole is read-only. */
  importLocked: boolean
  /** Statement line ids individually protected by a completed reconciliation. */
  lockedLineIds: Set<string>
}

type ReconLike = Pick<AccountReconciliationRow, 'id' | 'status' | 'import_id'>
type ItemLike = Pick<ReconciliationItemRow, 'reconciliation_id' | 'statement_line_id' | 'is_archived'>

export function computeImportLock(
  importId: string,
  reconciliations: ReconLike[],
  items: ItemLike[],
): ImportLock {
  const importLocked = reconciliations.some((r) => r.status === 'completed' && r.import_id === importId)

  const completedReconIds = new Set(
    reconciliations.filter((r) => r.status === 'completed').map((r) => r.id),
  )
  const lockedLineIds = new Set<string>()
  for (const it of items) {
    if (!it.is_archived && it.statement_line_id && completedReconIds.has(it.reconciliation_id)) {
      lockedLineIds.add(it.statement_line_id)
    }
  }

  return { importLocked, lockedLineIds }
}
