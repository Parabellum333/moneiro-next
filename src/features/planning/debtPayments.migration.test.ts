import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/**
 * Static guard on the debt-payments migration: verifies the security-critical
 * shape (RLS, membership writers, invoker functions, atomic RPCs, RPC-only
 * write guard, exact-split CHECK, idempotency, numeric money) without a
 * database. Behavioural coverage lives in supabase/tests/debt_payments.test.sql
 * and the live run.
 */
const migrationsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../supabase/migrations',
)

function migrationSql(): string {
  const file = readdirSync(migrationsDir).find((f) => f.endsWith('_debt_payments_engine.sql'))
  if (!file) throw new Error('debt payments migration not found')
  return readFileSync(join(migrationsDir, file), 'utf8')
    .replace(/--[^\n]*/g, '')
    .toLowerCase()
}

const sql = migrationSql()

describe('debt payments migration — security shape', () => {
  it('enables RLS on debt_payments with membership-scoped policies', () => {
    expect(sql).toContain('alter table public.debt_payments enable row level security')
    expect(sql).toContain('create policy debt_payments_select on public.debt_payments')
    expect(sql).toContain('create policy debt_payments_insert on public.debt_payments')
    expect(sql).toContain('create policy debt_payments_update on public.debt_payments')
    expect(sql).toContain("m.role in ('owner', 'admin', 'member')")
  })

  it('never uses SECURITY DEFINER; functions are INVOKER with fixed search_path', () => {
    expect(sql).not.toContain('security definer')
    expect(sql).toContain('security invoker')
    expect(sql).toContain("set search_path = ''")
  })

  it('never disables row level security', () => {
    expect(sql).not.toContain('disable row level security')
    expect(sql).not.toContain('bypassrls')
  })

  it('grants no DELETE and no anon access', () => {
    expect(sql).not.toMatch(/grant[^;]*delete/)
    expect(sql).not.toMatch(/grant[^;]*to anon/)
    expect(sql).toContain('from anon')
  })

  it('uses numeric (never float/real) for money', () => {
    expect(sql).not.toMatch(/\b(real|double precision|float)\b/)
    expect(sql).toContain('numeric(20, 4)')
  })
})

describe('debt payments migration — invariants', () => {
  it('enforces the exact split total = principal + interest + fee', () => {
    expect(sql).toContain('constraint debt_payments_total_split')
    expect(sql).toContain(
      'total_source_amount = principal_source_amount + interest_source_amount + fee_source_amount',
    )
  })

  it('makes payments idempotent via a unique client_request_id', () => {
    expect(sql).toContain('constraint debt_payments_client_request_uk unique (client_request_id)')
    expect(sql).toContain('transactions_client_request_uk')
  })

  it('restricts debt_payments writes to the RPCs via a guard trigger', () => {
    expect(sql).toContain('guard_debt_payments_rpc_only')
    expect(sql).toContain("current_setting('app.debt_payment_ctx', true)")
    expect(sql).toContain('debt_payments is written only through the payment rpcs')
    expect(sql).toContain('create trigger debt_payments_rpc_only')
  })
})

describe('debt payments migration — RPCs', () => {
  const RPCS = ['record_debt_payment', 'record_card_charge', 'archive_debt_payment']

  it('defines the payment/charge/archive RPCs', () => {
    for (const fn of RPCS) {
      expect(sql).toContain(`create or replace function public.${fn}(`)
    }
    expect(sql).toContain('create or replace function public.advance_debt_due(')
  })

  it('grants EXECUTE only to authenticated (revoked from public/anon)', () => {
    for (const fn of RPCS) {
      expect(sql).toContain(`grant execute on function public.${fn}(`)
      expect(sql).toContain(`revoke all on function public.${fn}(`)
    }
    expect(sql).not.toMatch(/grant execute on function[^;]*to anon/)
  })

  it('validates the core money and overpay rules', () => {
    expect(sql).toContain('total must equal principal + interest + fee')
    expect(sql).toContain('principal exceeds the outstanding debt')
    expect(sql).toContain('a card payment is principal-only')
    expect(sql).toContain('an exchange rate is required for a cross-currency payment')
    expect(sql).toContain('not a writable member of this household')
  })

  it('seeds the stable debt_interest and debt_fees categories and backfills them', () => {
    expect(sql).toContain("('debt_interest', 'expense'), ('debt_fees', 'expense')")
    expect(sql).toContain("cross join (values ('debt_interest'), ('debt_fees'))")
  })
})
