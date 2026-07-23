import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/**
 * Static guard on the planning migration (recurring, budgets, debts). Verifies
 * the security-critical shape without a database; behavioural coverage is in
 * supabase/tests and the live verification run.
 */
const migrationsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../supabase/migrations',
)

function planningSql(): string {
  const file = readdirSync(migrationsDir).find((f) =>
    f.endsWith('_planning_recurring_budget_debt.sql'),
  )
  if (!file) throw new Error('planning migration not found')
  return readFileSync(join(migrationsDir, file), 'utf8')
    .replace(/--[^\n]*/g, '')
    .toLowerCase()
}

const sql = planningSql()
const TABLES = [
  'recurring_rules',
  'recurring_occurrences',
  'budget_periods',
  'budget_allocations',
  'debt_details',
]

describe('planning migration', () => {
  it('enables RLS on every new table', () => {
    for (const t of TABLES) {
      expect(sql).toContain(`alter table public.${t} enable row level security`)
    }
  })

  it('scopes policies to authenticated; writers are owner/admin/member', () => {
    expect(sql).toContain('to authenticated')
    expect(sql).toContain("m.role in ('owner', 'admin', 'member')")
    expect(sql).toContain('(select auth.uid())')
  })

  it('grants no DELETE and no anon access', () => {
    expect(sql).not.toMatch(/grant[^;]*delete/)
    expect(sql).not.toMatch(/grant[^;]*to anon/)
  })

  it('never uses SECURITY DEFINER; functions are INVOKER with fixed search_path', () => {
    expect(sql).not.toContain('security definer')
    expect(sql).toContain('security invoker')
    expect(sql).toContain("set search_path = ''")
  })

  it('makes occurrence generation idempotent', () => {
    expect(sql).toContain('unique (rule_id, due_date)')
    expect(sql).toContain('on conflict (rule_id, due_date) do nothing')
  })

  it('enforces one active budget per household and month', () => {
    expect(sql).toContain('budget_periods_active_uk')
    expect(sql).toContain("where status = 'active'")
  })

  it('ties budget currency to the household base currency', () => {
    expect(sql).toContain('budget_periods_currency_is_base')
    expect(sql).toContain('references public.households (id, base_currency)')
  })

  it('links occurrences to real transactions within the same household', () => {
    expect(sql).toContain('recurring_occurrences_txn_same_household')
    expect(sql).toContain('recurring_occurrences_paid_shape')
  })

  it('keeps debt 1:1 with a liability account (no duplicated balance)', () => {
    expect(sql).toContain('debt_details_account_uk')
    expect(sql).toContain('check_debt_account')
    expect(sql).toContain('must reference a liability account')
  })

  it('uses numeric (never float/real) for money and rates', () => {
    expect(sql).not.toMatch(/\b(real|double precision|float)\b/)
    expect(sql).toContain('numeric(20, 4)')
  })

  it('budget_progress view is security_invoker (respects RLS)', () => {
    expect(sql).toContain('security_invoker = on')
  })
})
