import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/**
 * Static guard on the 3C.5d hotfix migration (import lifecycle F3 + FK covering
 * indexes F6): security shape (INVOKER, fixed search_path, no DEFINER, EXECUTE
 * only for authenticated), the atomic import status transitions, and the exact
 * covering indexes — all without a database.
 */
const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../supabase/migrations')

function sql(): string {
  const file = readdirSync(migrationsDir).find((f) => f.endsWith('_reconciliation_import_lifecycle_and_fk_indexes.sql'))
  if (!file) throw new Error('import-lifecycle migration not found')
  return readFileSync(join(migrationsDir, file), 'utf8').toLowerCase()
}
const s = sql()
const noComments = s.replace(/--[^\n]*/g, '')

describe('import-lifecycle migration — security shape', () => {
  it('replaces the three lifecycle RPCs as SECURITY INVOKER with a fixed search_path', () => {
    for (const fn of [
      'create_account_reconciliation',
      'complete_account_reconciliation',
      'reopen_account_reconciliation',
    ]) {
      expect(noComments).toContain(`create or replace function public.${fn}(`)
    }
    expect(noComments).toContain('security invoker')
    expect(noComments).toContain("set search_path = ''")
  })

  it('never uses SECURITY DEFINER and grants no anon access', () => {
    expect(noComments).not.toContain('security definer')
    expect(noComments).not.toMatch(/grant[^;]*to anon/)
    // EXECUTE is granted only to authenticated; anon/public are revoked.
    expect(noComments).toContain('from public, anon')
    expect(noComments).toContain('to authenticated')
  })
})

describe('import-lifecycle migration — F3 status transitions', () => {
  it('drives the import status atomically inside the RPCs', () => {
    // create → reviewed (only from a non-final state), complete → committed, reopen → reviewed.
    expect(noComments).toContain("update public.bank_statement_imports set status = 'reviewed'")
    expect(noComments).toContain("update public.bank_statement_imports set status = 'committed'")
    expect(noComments).toContain("status in ('staging', 'reviewed')")
    // A manual reconciliation touches no import: each update is guarded by import_id.
    expect(noComments).toContain('if p_import_id is not null then')
    expect(noComments).toContain('if v_r.import_id is not null then')
  })
})

describe('import-lifecycle migration — F6 covering indexes', () => {
  const expectedIndexes: [string, string][] = [
    ['reconciliation_items_statement_line_idx', 'public.reconciliation_items (statement_line_id)'],
    ['reconciliation_items_account_idx', 'public.reconciliation_items (account_id)'],
    ['account_reconciliations_import_idx', 'public.account_reconciliations (import_id)'],
    ['account_reconciliations_completed_by_idx', 'public.account_reconciliations (completed_by)'],
    ['account_reconciliations_reopened_by_idx', 'public.account_reconciliations (reopened_by)'],
    ['bank_statement_imports_imported_by_idx', 'public.bank_statement_imports (imported_by)'],
    ['reconciliation_audit_actor_idx', 'public.reconciliation_audit_events (actor_id)'],
    ['statement_matches_confirmed_by_idx', 'public.statement_transaction_matches (confirmed_by)'],
    ['savings_interest_fee_txn_idx', 'public.savings_interest_events (fee_transaction_id)'],
    ['savings_interest_withholding_txn_idx', 'public.savings_interest_events (withholding_transaction_id)'],
  ]

  it('creates every audit-flagged FK index with IF NOT EXISTS (no duplicates)', () => {
    for (const [name, target] of expectedIndexes) {
      expect(noComments).toContain(`create index if not exists ${name}`)
      expect(noComments).toContain(`on ${target}`)
    }
  })

  it('does not re-index transaction_id (already covered by reconciliation_items_txn_idx)', () => {
    expect(noComments).not.toContain('reconciliation_items (transaction_id)')
  })
})
