import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/**
 * Static guard on the 3C.5a reconciliation migration: verifies the
 * security-critical shape (RLS, membership writers, invoker RPCs, RPC-only /
 * append-only guards, reconciled-transaction lock, security_invoker view,
 * numeric money, no anon/DEFINER) without a database.
 */
const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../supabase/migrations')

function sql(): string {
  const file = readdirSync(migrationsDir).find((f) => f.endsWith('_reconciliation_engine.sql'))
  if (!file) throw new Error('reconciliation migration not found')
  return readFileSync(join(migrationsDir, file), 'utf8').replace(/--[^\n]*/g, '').toLowerCase()
}
const s = sql()

const TABLES = [
  'bank_statement_imports',
  'bank_statement_lines',
  'statement_transaction_matches',
  'account_reconciliations',
  'reconciliation_items',
  'reconciliation_audit_events',
]

describe('reconciliation migration — security shape', () => {
  it('enables RLS with membership-scoped policies on every table', () => {
    for (const t of TABLES) {
      expect(s).toContain(`alter table public.${t} enable row level security`)
    }
    // Policies are generated in a loop; check the generated pattern + roles.
    expect(s).toContain('create policy %1$s_select on public.%1$s')
    expect(s).toContain("m.role in (''owner'',''admin'',''member'')")
  })

  it('never uses SECURITY DEFINER; functions are INVOKER with a fixed search_path', () => {
    expect(s).not.toContain('security definer')
    expect(s).toContain('security invoker')
    expect(s).toContain("set search_path = ''")
  })

  it('never disables RLS, grants no anon access', () => {
    expect(s).not.toContain('disable row level security')
    expect(s).not.toContain('bypassrls')
    expect(s).not.toMatch(/grant[^;]*to anon/)
    expect(s).toContain('from anon')
  })

  it('uses numeric (never float/real) for money and a security_invoker view', () => {
    expect(s).not.toMatch(/\b(real|double precision|float)\b/)
    expect(s).toContain('numeric(20, 4)')
    expect(s).toContain('create view public.transaction_effects with (security_invoker = on)')
  })

  it('guards sensitive writes: confirm / RPC-only / append-only audit', () => {
    expect(s).toContain('guard_match_confirm')
    expect(s).toContain('guard_recon_rpc_only')
    expect(s).toContain("current_setting('app.recon_ctx', true) is distinct from 'on'")
    // Audit table has no UPDATE grant (append-only) and an rpc-only guard.
    expect(s).toContain('grant select, insert on table public.reconciliation_audit_events')
    expect(s).toContain('create trigger reconciliation_audit_rpc_only')
  })

  it('locks reconciled transactions at the DB level', () => {
    expect(s).toContain('guard_reconciled_transaction')
    expect(s).toContain('create trigger transactions_reconciled_guard before update on public.transactions')
    expect(s).toContain('a reconciled transaction cannot change')
  })
})

describe('reconciliation migration — RPCs & invariants', () => {
  it('defines the atomic RPCs with EXECUTE only for authenticated', () => {
    for (const fn of [
      'confirm_statement_match',
      'complete_account_reconciliation',
      'create_reconciliation_adjustment',
      'reopen_account_reconciliation',
      'create_transaction_from_statement_line',
    ]) {
      expect(s).toContain(`create or replace function public.${fn}(`)
      expect(s).toContain(`grant execute on function public.${fn}(`)
      expect(s).not.toMatch(new RegExp(`grant execute on function public.${fn}[^;]*to anon`))
    }
  })

  it('enforces the balance, allocation and reopen invariants', () => {
    expect(s).toContain('the reconciliation does not balance')
    expect(s).toContain('the confirmed allocation exceeds the statement line amount')
    expect(s).toContain('the confirmed allocation exceeds the transaction effect on this account')
    expect(s).toContain('reopen the later reconciliation first')
    expect(s).toContain('a reason is required')
  })

  it('dedups lines and keeps composite same-household FKs', () => {
    expect(s).toContain('create unique index bank_statement_lines_dedup_uk')
    expect(s).toContain('references public.accounts (id, household_id)')
    expect(s).toContain('client_request_id uuid not null')
  })
})
