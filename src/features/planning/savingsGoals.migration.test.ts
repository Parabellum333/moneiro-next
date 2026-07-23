import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/**
 * Static guard on the 3C.4 savings/goals migrations: verifies the
 * security-critical shape (RLS, membership writers, invoker RPCs, RPC-only write
 * guard, composite same-household FKs, numeric money, no DELETE/anon/DEFINER)
 * without a database.
 */
const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '../../../supabase/migrations')

function sqlFor(suffix: string): string {
  const file = readdirSync(migrationsDir).find((f) => f.endsWith(suffix))
  if (!file) throw new Error(`migration not found: ${suffix}`)
  return readFileSync(join(migrationsDir, file), 'utf8')
    .replace(/--[^\n]*/g, '')
    .toLowerCase()
}

const sql = sqlFor('_savings_goals_deposits_emergency.sql')
const fixSql = sqlFor('_fix_save_savings_goal_household.sql')

const NEW_TABLES = [
  'savings_goals',
  'goal_reserve_events',
  'savings_rate_periods',
  'savings_interest_events',
]

describe('savings migration — security shape', () => {
  it('enables RLS on every new table with membership-scoped policies', () => {
    for (const t of NEW_TABLES) {
      expect(sql).toContain(`alter table public.${t} enable row level security`)
      expect(sql).toContain(`create policy ${t}_select on public.${t}`)
      expect(sql).toContain(`create policy ${t}_insert on public.${t}`)
      expect(sql).toContain(`create policy ${t}_update on public.${t}`)
    }
    expect(sql).toContain("m.role in ('owner', 'admin', 'member')")
  })

  it('never uses SECURITY DEFINER; functions are INVOKER with a fixed search_path', () => {
    expect(sql).not.toContain('security definer')
    expect(sql).toContain('security invoker')
    expect(sql).toContain("set search_path = ''")
    expect(fixSql).not.toContain('security definer')
    expect(fixSql).toContain('security invoker')
  })

  it('never disables RLS and grants no DELETE / no anon access', () => {
    expect(sql).not.toContain('disable row level security')
    expect(sql).not.toContain('bypassrls')
    expect(sql).not.toMatch(/grant[^;]*delete/)
    expect(sql).not.toMatch(/grant[^;]*to anon/)
    expect(sql).toContain('from anon')
  })

  it('uses numeric (never float/real) for money', () => {
    expect(sql).not.toMatch(/\b(real|double precision|float)\b/)
    expect(sql).toContain('numeric(20, 4)')
  })

  it('guards the event tables so they are written only through the RPCs', () => {
    expect(sql).toContain('guard_savings_rpc_only')
    expect(sql).toContain("current_setting('app.savings_ctx', true) is distinct from 'on'")
    expect(sql).toContain('create trigger goal_reserve_events_rpc_only')
    expect(sql).toContain('create trigger savings_interest_events_rpc_only')
  })
})

describe('savings migration — model & RPCs', () => {
  it('keeps goal progress derived (views), never a stored balance', () => {
    expect(sql).toContain('create view public.account_reserved_totals')
    expect(sql).toContain('create view public.goal_reserved_totals')
    expect(sql).toContain('security_invoker = on')
    // No column literally named a stored "reserved balance" on the goal table.
    expect(sql).not.toContain('reserved_balance numeric')
  })

  it('enforces one active dedicated goal per account and same-household FKs', () => {
    expect(sql).toContain('create unique index savings_goals_one_active_dedicated')
    expect(sql).toContain("funding_mode = 'dedicated_account' and status = 'active'")
    expect(sql).toContain('references public.accounts (id, household_id)')
    expect(sql).toContain('references public.savings_goals (id, household_id)')
  })

  it('defines the sensitive RPCs with EXECUTE only for authenticated', () => {
    for (const fn of [
      'reserve_goal_funds',
      'release_goal_funds',
      'record_savings_interest',
      'archive_savings_interest',
    ]) {
      expect(sql).toContain(`create or replace function public.${fn}(`)
      expect(sql).toContain(`grant execute on function public.${fn}(`)
      expect(sql).not.toMatch(new RegExp(`grant execute on function public.${fn}[^;]*to anon`))
    }
    // Idempotency + exact net split are enforced.
    expect(sql).toContain('client_request_id uuid not null')
    expect(sql).toContain('net_amount = gross_amount - withholding_amount - fee_amount')
    expect(sql).toContain("the reservation exceeds the available balance")
  })

  it('adds is_essential and the three system categories', () => {
    expect(sql).toContain('add column is_essential boolean')
    expect(sql).toContain("'savings_interest'")
    expect(sql).toContain("'withholding_tax'")
    expect(sql).toContain("'bank_fees'")
  })

  it('extends savings_details without re-adding reused columns', () => {
    for (const col of ['product_type', 'rate_type', 'rate_kind', 'interest_method',
      'term_months', 'auto_renewal', 'withholding_tax_rate', 'contract_status']) {
      expect(sql).toContain(`add column ${col}`)
    }
    expect(sql).not.toContain('add column apy')
    expect(sql).not.toContain('add column planned_contribution')
    expect(sql).not.toContain('add column compounding ')
  })
})
