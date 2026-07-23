import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/**
 * Static guard on the debt-contracts migration: verifies the security-critical
 * shape (RLS, membership writers, invoker RPC, extended enums, composite FK,
 * numeric money, no DELETE/anon/DEFINER) without a database.
 */
const migrationsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../supabase/migrations',
)

function migrationSql(): string {
  const file = readdirSync(migrationsDir).find((f) => f.endsWith('_debt_contracts.sql'))
  if (!file) throw new Error('debt contracts migration not found')
  return readFileSync(join(migrationsDir, file), 'utf8')
    .replace(/--[^\n]*/g, '')
    .toLowerCase()
}

const sql = migrationSql()

describe('debt contracts migration — security shape', () => {
  it('enables RLS on debt_rate_periods with membership-scoped policies', () => {
    expect(sql).toContain('alter table public.debt_rate_periods enable row level security')
    expect(sql).toContain('create policy debt_rate_periods_select on public.debt_rate_periods')
    expect(sql).toContain('create policy debt_rate_periods_insert on public.debt_rate_periods')
    expect(sql).toContain('create policy debt_rate_periods_update on public.debt_rate_periods')
    expect(sql).toContain("m.role in ('owner', 'admin', 'member')")
  })

  it('never uses SECURITY DEFINER; functions are INVOKER with a fixed search_path', () => {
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

describe('debt contracts migration — model & RPC', () => {
  it('adds the missing contract columns (and no obvious duplicates)', () => {
    for (const col of [
      'first_payment_date',
      'original_term_installments',
      'remaining_installments',
      'amortization_method',
      'interest_calculation_method',
      'interest_only_installments',
      'balloon_amount',
      'periodic_fee',
      'prepayment_penalty_type',
      'prepayment_penalty_value',
      'contract_status',
    ]) {
      expect(sql).toContain(`add column ${col}`)
    }
    // Reused fields are NOT re-added.
    expect(sql).not.toContain('add column current_apr')
    expect(sql).not.toContain('add column original_principal')
    expect(sql).not.toContain('add column day_count_basis')
  })

  it('extends the frequency and rate-type enums', () => {
    expect(sql).toContain("in ('weekly', 'biweekly', 'monthly', 'quarterly', 'annually')")
    expect(sql).toContain("in ('fixed', 'variable', 'zero_interest')")
  })

  it('advances every payment frequency deterministically', () => {
    expect(sql).toContain("when 'quarterly' then (p_date + interval '3 months')::date")
    expect(sql).toContain("when 'annually' then (p_date + interval '1 year')::date")
  })

  it('keeps rate history unique per debt and same-household', () => {
    expect(sql).toContain('constraint debt_rate_periods_uk unique (debt_detail_id, effective_from)')
    expect(sql).toContain('references public.debt_details (id, household_id)')
  })

  it('defines save_debt_contract with EXECUTE only for authenticated', () => {
    expect(sql).toContain('create or replace function public.save_debt_contract(')
    expect(sql).toContain('grant execute on function public.save_debt_contract(')
    expect(sql).toContain('revoke all on function public.save_debt_contract(')
    expect(sql).not.toMatch(/grant execute on function[^;]*to anon/)
    expect(sql).toContain('not a writable member of this household')
    expect(sql).toContain('a contract applies only to a liability account')
  })
})
