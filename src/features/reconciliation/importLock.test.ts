import { describe, expect, it } from 'vitest'
import { computeImportLock } from './importLock'
import type { AccountReconciliationRow, ReconciliationItemRow } from '@/lib/supabase/database.types'

/**
 * F5: the import lock must be precise. A completed manual reconciliation
 * (import_id NULL) must not lock an unrelated import; a completed LINKED
 * reconciliation must lock its import; reopening must release it.
 */

function recon(p: Partial<AccountReconciliationRow>): AccountReconciliationRow {
  return p as AccountReconciliationRow
}
function item(p: Partial<ReconciliationItemRow>): ReconciliationItemRow {
  return p as ReconciliationItemRow
}

describe('computeImportLock (F5)', () => {
  it('(a) a completed manual reconciliation does not lock an unrelated import', () => {
    const { importLocked, lockedLineIds } = computeImportLock(
      'impA',
      [recon({ id: 'rManual', status: 'completed', import_id: null })],
      // The manual reconciliation snapshotted a line that is NOT part of impA.
      [item({ reconciliation_id: 'rManual', statement_line_id: 'lineX', is_archived: false })],
    )
    expect(importLocked).toBe(false)
    expect(lockedLineIds.has('impA-line-1')).toBe(false)
    // The specific reconciled line stays individually protected, but nothing else.
    expect(lockedLineIds.has('lineX')).toBe(true)
  })

  it('(b) a completed linked reconciliation locks its import', () => {
    const { importLocked } = computeImportLock(
      'impA',
      [recon({ id: 'rA', status: 'completed', import_id: 'impA' })],
      [item({ reconciliation_id: 'rA', statement_line_id: 'impA-line-1', is_archived: false })],
    )
    expect(importLocked).toBe(true)
  })

  it('(c) reopening the linked reconciliation unlocks the import and its lines', () => {
    const { importLocked, lockedLineIds } = computeImportLock(
      'impA',
      // Reopen flips status out of 'completed' …
      [recon({ id: 'rA', status: 'reopened', import_id: 'impA' })],
      // … and archives the items, so no line stays locked.
      [item({ reconciliation_id: 'rA', statement_line_id: 'impA-line-1', is_archived: true })],
    )
    expect(importLocked).toBe(false)
    expect(lockedLineIds.size).toBe(0)
  })

  it('locks only the individual lines of a completed reconciliation when the import is not linked', () => {
    const { importLocked, lockedLineIds } = computeImportLock(
      'impA',
      [
        recon({ id: 'rManual', status: 'completed', import_id: null }),
        recon({ id: 'rOther', status: 'draft', import_id: 'impA' }),
      ],
      [
        item({ reconciliation_id: 'rManual', statement_line_id: 'impA-line-2', is_archived: false }),
        item({ reconciliation_id: 'rOther', statement_line_id: 'impA-line-3', is_archived: false }),
      ],
    )
    expect(importLocked).toBe(false)
    // Locked by the completed manual reconciliation's snapshot …
    expect(lockedLineIds.has('impA-line-2')).toBe(true)
    // … but a draft reconciliation locks nothing.
    expect(lockedLineIds.has('impA-line-3')).toBe(false)
  })
})
