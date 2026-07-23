import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/**
 * Static guard on the smart-products migration: verifies the security-critical
 * shape (RLS, membership writers, invoker functions, atomic RPCs, type gating,
 * numeric money, no DELETE/anon/DEFINER) without a database. Behavioural
 * coverage lives in supabase/tests/smart_products.test.sql and the live run.
 */
const migrationsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../supabase/migrations',
)

function migrationSql(): string {
  const file = readdirSync(migrationsDir).find((f) =>
    f.endsWith('_smart_account_products.sql'),
  )
  if (!file) throw new Error('smart products migration not found')
  return readFileSync(join(migrationsDir, file), 'utf8')
    .replace(/--[^\n]*/g, '')
    .toLowerCase()
}

const sql = migrationSql()

describe('smart products migration — security shape', () => {
  it('enables RLS on savings_details', () => {
    expect(sql).toContain('alter table public.savings_details enable row level security')
  })

  it('scopes savings_details policies to authenticated with membership writers', () => {
    expect(sql).toContain('create policy savings_details_select on public.savings_details')
    expect(sql).toContain('create policy savings_details_insert on public.savings_details')
    expect(sql).toContain('create policy savings_details_update on public.savings_details')
    expect(sql).toContain("m.role in ('owner', 'admin', 'member')")
    expect(sql).toContain('(select auth.uid())')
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

  it('grants no DELETE and no anon access on savings_details', () => {
    expect(sql).not.toMatch(/grant[^;]*delete/)
    expect(sql).not.toMatch(/grant[^;]*to anon/)
    expect(sql).toContain('from anon')
  })

  it('uses numeric (never float/real) for money and rate columns', () => {
    expect(sql).not.toMatch(/\b(real|double precision|float)\b/)
    expect(sql).toContain('numeric(20, 4)')
    expect(sql).toContain('numeric(9, 6)')
  })
})

describe('smart products migration — atomic RPCs', () => {
  const RPCS = [
    'create_account_with_debt',
    'create_account_with_savings',
    'update_account_with_debt',
    'update_account_with_savings',
  ]

  it('defines all four atomic account+details RPCs', () => {
    for (const fn of RPCS) {
      expect(sql).toContain(`create or replace function public.${fn}(`)
    }
  })

  it('grants EXECUTE only to authenticated (revoked from public/anon)', () => {
    for (const fn of RPCS) {
      expect(sql).toContain(`grant execute on function public.${fn}(`)
      expect(sql).toContain(`revoke all on function public.${fn}(`)
    }
    // No RPC is left executable by anon.
    expect(sql).not.toMatch(/grant execute on function[^;]*to anon/)
  })

  it('verifies household membership before writing', () => {
    expect(sql).toContain('not a writable member of this household')
  })

  it('stores the owed magnitude with the correct negative sign', () => {
    expect(sql).toContain('-abs(p_current_balance::numeric(20, 4))')
  })
})

describe('smart products migration — validation triggers & checks', () => {
  it('gates card-only terms to card accounts and loan-only terms to loans', () => {
    expect(sql).toContain('card terms are only valid for a card account')
    expect(sql).toContain('loan terms are only valid for a loan account')
  })

  it('requires a savings account to be a savings asset', () => {
    expect(sql).toContain('savings_details.account_id must reference a savings asset account')
  })

  it('keeps the debt account a liability', () => {
    expect(sql).toContain('debt_details.account_id must reference a liability account')
  })

  it('constrains overdraft to checking accounts only, non-negative', () => {
    expect(sql).toContain('accounts_overdraft_checking_only')
    expect(sql).toContain('accounts_overdraft_nonneg')
  })

  it('adds the new debt term columns and a 1:1 savings table', () => {
    for (const col of [
      'product_kind',
      'interest_rate_type',
      'term_months',
      'scheduled_payment',
      'credit_limit',
      'min_payment_mode',
      'promo_apr',
    ]) {
      expect(sql).toContain(`add column ${col}`)
    }
    expect(sql).toContain('constraint savings_details_account_uk unique (account_id)')
  })
})
