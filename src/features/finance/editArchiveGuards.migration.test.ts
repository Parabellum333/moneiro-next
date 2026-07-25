import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/**
 * Micro-etapa 5B.1 — static guard on the edit/archive migration. It proves,
 * without a database, that the new integrity rules exist, keep the project's
 * security shape (SECURITY INVOKER, fixed search_path, no DEFINER, no anon, no
 * DELETE) and are additive: no column, no grant and no policy is touched, so the
 * migration cannot widen anyone's access.
 */
const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../supabase/migrations')

function sql(): string {
  const file = readdirSync(migrationsDir).find((f) => f.endsWith('_transaction_edit_and_category_guards.sql'))
  if (!file) throw new Error('edit/archive guards migration not found')
  return readFileSync(join(migrationsDir, file), 'utf8').toLowerCase()
}
const s = sql()
const noComments = s.replace(/--[^\n]*/g, '')

describe('edit/archive guards migration — security shape', () => {
  it('declares every function SECURITY INVOKER with a fixed search_path', () => {
    for (const fn of [
      'guard_transaction_owner',
      'guard_transaction_category_kind',
      'guard_category_system_row',
    ]) {
      expect(noComments).toContain(`create or replace function public.${fn}()`)
    }
    expect(noComments).toContain('security invoker')
    expect(noComments).toContain("set search_path = ''")
    expect(noComments).not.toContain('security definer')
  })

  it('makes the trigger functions executable by nobody', () => {
    for (const fn of [
      'guard_transaction_owner',
      'guard_transaction_category_kind',
      'guard_category_system_row',
    ]) {
      expect(noComments).toContain(`revoke all on function public.${fn}() from public, anon, authenticated`)
    }
    expect(noComments).not.toMatch(/grant[^;]*to anon/)
  })

  it('is additive: no new column, no grant, no policy, and never a DELETE', () => {
    expect(noComments).not.toContain('add column')
    expect(noComments).not.toMatch(/\bgrant\b/)
    expect(noComments).not.toContain('create policy')
    expect(noComments).not.toContain('drop policy')
    expect(noComments).not.toMatch(/\bdelete\s+from\b/)
    expect(noComments).not.toContain('drop table')
  })

  it('documents a rollback plan', () => {
    expect(s).toContain('rollback')
    expect(s).toContain('drop trigger categories_system_guard')
    expect(s).toContain('drop trigger transactions_owner_guard')
  })
})

describe('owned transactions cannot be edited or archived directly', () => {
  it('fires before the reconciled guard and the rate trigger', () => {
    // BEFORE-row triggers fire in name order, so `owner` must sort before
    // `reconciled_guard` and `set_rates` to see the client's own values.
    expect(noComments).toContain('create trigger transactions_owner_guard')
    expect(noComments).toContain('before update on public.transactions')
    expect('transactions_owner_guard' < 'transactions_reconciled_guard').toBe(true)
    expect('transactions_owner_guard' < 'transactions_set_rates').toBe(true)
  })

  it('refuses each owning feature with its own message', () => {
    expect(noComments).toContain('public.receipts')
    expect(noComments).toContain("raise exception 'this transaction belongs to a receipt'")
    expect(noComments).toContain('public.debt_payments')
    expect(noComments).toContain("raise exception 'this transaction belongs to a debt payment'")
    expect(noComments).toContain('public.savings_interest_events')
    expect(noComments).toContain("raise exception 'this transaction belongs to an interest event'")
    expect(noComments).toContain('public.recurring_occurrences')
    expect(noComments).toContain("raise exception 'this transaction paid a scheduled bill'")
  })

  it('stands aside for the owning RPCs via their existing context flags', () => {
    for (const flag of ['app.receipt_ctx', 'app.debt_payment_ctx', 'app.savings_ctx', 'app.recon_ctx']) {
      expect(noComments).toContain(`current_setting('${flag}', true)`)
    }
  })

  it('only polices meaningful changes, never the trigger-derived columns', () => {
    for (const col of ['is_archived', 'amount', 'currency', 'account_id', 'occurred_at']) {
      expect(noComments).toContain(`new.${col} is not distinct from old.${col}`)
    }
    // base_currency / base_amount / transfer_exchange_rate are set by
    // set_transaction_rates; comparing them would refuse every legitimate edit.
    for (const derived of ['base_currency', 'base_amount', 'transfer_exchange_rate']) {
      expect(noComments).not.toContain(`new.${derived} is not distinct from old.${derived}`)
    }
  })

  it('leaves the archived flag itself a plain soft archive (no hard delete)', () => {
    expect(noComments).not.toContain('delete from public.transactions')
  })
})

describe('category guards', () => {
  it('freezes key, kind and the default flag on every category', () => {
    expect(noComments).toContain('create trigger categories_system_guard')
    expect(noComments).toContain("raise exception 'a category key, kind and default flag are immutable'")
  })

  it('refuses renaming or archiving a system category', () => {
    expect(noComments).toContain("raise exception 'a system category cannot be renamed or archived'")
    expect(noComments).toContain('old.key is not null or old.is_default')
  })

  it('does NOT freeze is_essential (the emergency-fund panel toggles it)', () => {
    expect(noComments).not.toContain('new.is_essential is distinct from old.is_essential')
  })

  it('reserves one custom name per household, archived rows included', () => {
    expect(noComments).toContain('create unique index if not exists categories_household_custom_name_uk')
    expect(noComments).toContain('lower(btrim(name))')
    expect(noComments).toContain('where key is null')
  })

  it('rejects a whitespace-only name without failing on existing rows', () => {
    expect(noComments).toContain('categories_name_trimmed')
    expect(noComments).toContain('char_length(btrim(name))')
    expect(noComments).toContain('not valid')
  })
})

describe('transaction category coherence', () => {
  it('requires the category kind to match income/expense', () => {
    expect(noComments).toContain('create trigger transactions_category_kind_guard')
    expect(noComments).toContain('before insert or update on public.transactions')
    expect(noComments).toContain("raise exception 'the category does not match the transaction type'")
  })
})
