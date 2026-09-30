import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const migrations = join(root, 'supabase/migrations')
const migrationName = readdirSync(migrations).find((name) =>
  name.endsWith('_transaction_lifecycle.sql'),
)
if (!migrationName) throw new Error('transaction lifecycle migration not found')
const sql = readFileSync(join(migrations, migrationName), 'utf8').toLowerCase()
const code = sql.replace(/--[^\n]*/g, '')
const service = readFileSync(join(root, 'src/features/finance/transactionsService.ts'), 'utf8')

describe('Gate 23 transaction lifecycle migration', () => {
  it('exposes paired SECURITY INVOKER verbs only to authenticated callers', () => {
    for (const fn of ['archive_transaction', 'restore_transaction']) {
      expect(code).toContain(`create or replace function public.${fn}(p_transaction_id uuid)`)
      expect(code).toContain(`revoke all on function public.${fn}(uuid) from public, anon`)
      expect(code).toContain(`grant execute on function public.${fn}(uuid) to authenticated`)
    }
    expect(code).not.toContain('security definer')
    expect(code).toContain("security invoker set search_path = ''")
  })

  it('closes direct flag writes while preserving every existing parent context', () => {
    expect(code).toContain('create trigger aa_transactions_lifecycle_guard')
    expect(code).toContain("current_setting('app.transaction_lifecycle_id', true) = old.id::text")
    for (const context of [
      'app.receipt_ctx',
      'app.debt_payment_ctx',
      'app.savings_ctx',
      'app.recon_ctx',
    ]) {
      expect(code).toContain(`current_setting('${context}', true)`)
    }
  })

  it('treats receipt, debt, interest and recurring ownership as permanent', () => {
    for (const table of [
      'public.receipts',
      'public.debt_payments',
      'public.savings_interest_events',
      'public.recurring_occurrences',
    ]) {
      expect(code).toContain(table)
    }
    expect(code).not.toContain('where e.is_archived = false')
    expect(code).not.toContain("where o.transaction_id = new.id and o.status = 'paid'")
  })

  it('changes only is_archived and never deletes, rewrites or recomputes money', () => {
    expect(code).toContain('update public.transactions set is_archived = true')
    expect(code).toContain('update public.transactions set is_archived = false')
    expect(code).not.toMatch(/update public\.transactions set[^;]*(amount|currency|account_id|to_amount)/s)
    expect(code).not.toContain('delete from public.transactions')
    expect(code).not.toContain('insert into public.transactions')
  })

  it('provides a bounded, exact-money archived history with its own partial index', () => {
    expect(code).toContain('transactions_household_archived_keyset_idx')
    expect(code).toContain('where is_archived = true')
    expect(code).toContain('public.list_archived_transactions_page')
    expect(code).toContain('limit v_limit + 1')
    expect(code).toContain('t.amount::numeric(20, 4)::text')
    expect(code).toContain('t.to_amount::numeric(20, 4)::text')
    expect(code).toContain('t.base_amount::numeric(20, 4)::text')
  })

  it('routes both client verbs through RPCs with no direct archive-state update', () => {
    expect(service).toContain(".rpc('archive_transaction'")
    expect(service).toContain(".rpc('restore_transaction'")
    expect(service).not.toContain(".update({ is_archived:")
  })

  it('documents the exact rollback boundary', () => {
    expect(sql).toContain('rollback rehearsal')
    expect(sql).toContain('20260821215621_debt_payment_restore_and_line_lifecycle.sql')
  })
})
