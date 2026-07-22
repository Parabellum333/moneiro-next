import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/**
 * Static guard on the finance migrations: verifies the security-critical shape
 * (RLS, membership checks, no DELETE, no SECURITY DEFINER, safe functions/view)
 * without a database. Behavioural cross-household isolation is covered by
 * supabase/tests/finance_rls.test.sql via `supabase test db`.
 */
const migrationsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../supabase/migrations',
)

/** Reads the finance migrations with `-- ...` comments stripped, so the
 *  assertions test the actual DDL rather than explanatory prose. */
function allFinanceSql(): string {
  return readdirSync(migrationsDir)
    .filter((f) => /finance_core|balances_view_grants|transfer_effective_rate/.test(f))
    .map((f) => readFileSync(join(migrationsDir, f), 'utf8'))
    .join('\n')
    .replace(/--[^\n]*/g, '')
    .toLowerCase()
}

const sql = allFinanceSql()
const TABLES = [
  'households',
  'household_members',
  'accounts',
  'categories',
  'transactions',
  'transaction_splits',
]

describe('finance migrations', () => {
  it('enables RLS on every exposed table', () => {
    for (const table of TABLES) {
      expect(sql).toContain(`alter table public.${table} enable row level security`)
    }
  })

  it('never uses SECURITY DEFINER', () => {
    expect(sql).not.toContain('security definer')
  })

  it('uses SECURITY INVOKER + fixed search_path for functions and the view', () => {
    expect(sql).toContain('security invoker')
    expect(sql).toContain("set search_path = ''")
    expect(sql).toContain('security_invoker = on') // account_balances view
  })

  it('scopes policies to authenticated with membership/ownership checks', () => {
    expect(sql).toContain('to authenticated')
    expect(sql).toContain('public.household_members')
    expect(sql).toContain('(select auth.uid())')
  })

  it('grants no DELETE and no anon access', () => {
    expect(sql).not.toMatch(/grant[^;]*delete/)
    // anon is only ever revoked, never granted.
    expect(sql).not.toMatch(/grant[^;]*to anon/)
    expect(sql).toContain('from anon')
  })

  it('keeps transfers atomic in a single row via a shape constraint', () => {
    expect(sql).toContain('transactions_transfer_shape')
  })

  it('uses numeric (never float/real) for money columns', () => {
    expect(sql).not.toMatch(/\b(real|double precision|float)\b/)
    expect(sql).toContain('numeric(20, 4)')
  })
})
