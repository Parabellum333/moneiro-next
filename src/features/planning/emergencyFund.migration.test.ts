import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/**
 * Premium 1.0 Gate 9b-e-d-b — static guard on the emergency-fund migration.
 *
 * Behaviour is proved against real PostgreSQL in
 * `supabase/tests/emergency_fund_essential_spend.test.sql`. What this file
 * guards is the shape a behavioural test cannot easily notice going missing: a
 * `security definer` slipped in, an unpinned `search_path`, a forgotten
 * `revoke`, or the money columns quietly reverting to `numeric` and being
 * serialised as JSON numbers.
 */
const migrationsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../supabase/migrations',
)

function emergencyFundSql(): string {
  const file = readdirSync(migrationsDir).find((f) =>
    f.endsWith('_emergency_fund_essential_spend_summary.sql'),
  )
  if (!file) throw new Error('emergency fund migration not found')
  return readFileSync(join(migrationsDir, file), 'utf8')
}

const raw = emergencyFundSql()
/** Comments stripped, so prose about a keyword never satisfies an assertion. */
const sql = raw.replace(/--[^\n]*/g, '').toLowerCase()

describe('emergency fund migration', () => {
  describe('the aggregate', () => {
    it('takes the household and both window bounds', () => {
      expect(sql).toContain('create or replace function public.summarize_essential_spend(')
      expect(sql).toContain('p_household_id uuid')
      expect(sql).toContain('p_since date')
      expect(sql).toContain('p_until date')
    })

    it('is security invoker, never definer', () => {
      expect(sql).toContain('security invoker')
      expect(sql).not.toContain('security definer')
    })

    it('pins search_path to the empty string', () => {
      expect(sql).toContain("set search_path = ''")
    })

    it('is stable, so it cannot write', () => {
      expect(sql).toMatch(/stable\s+security invoker/)
    })

    it('refuses an unauthenticated caller and a non-member', () => {
      expect(sql).toContain('auth.uid()')
      expect(sql).toContain("errcode = '28000'")
      expect(sql).toContain('public.household_members')
      expect(sql).toContain("errcode = '42501'")
    })

    it('refuses a null, inverted or unbounded window', () => {
      expect(sql).toContain('p_since is null')
      expect(sql).toContain('p_until is null')
      expect(sql).toContain('p_since > p_until')
      expect(sql).toContain('(p_until - p_since) > 400')
    })

    it('closes the window at BOTH ends, which is what excludes the future', () => {
      expect(sql).toContain('t.occurred_at >= p_since')
      expect(sql).toContain('t.occurred_at <= p_until')
    })

    it('counts only non-archived expenses in non-archived essential categories', () => {
      expect(sql).toContain('t.is_archived = false')
      expect(sql).toContain("t.type = 'expense'")
      expect(sql).toContain('c.is_essential = true')
      expect(sql).toContain('c.is_archived = false')
    })

    it('joins categories within the same household, never across households', () => {
      expect(sql).toContain('c.household_id = t.household_id')
    })

    it('reads base_amount only — nothing here converts a currency', () => {
      expect(sql).toContain('sum(t.base_amount)')
      expect(sql).not.toContain('fx_rate')
      expect(sql).not.toContain('exchange_rate')
    })

    it('takes the base currency from the household, not a goal or an account', () => {
      expect(sql).toContain('h.base_currency')
      expect(sql).toContain('from public.households h')
    })

    it('separates cleared from pending and never averages pending', () => {
      expect(sql).toContain("where t.status = 'cleared'")
      expect(sql).toContain("where t.status = 'pending'")
    })

    it('counts rows without a base amount instead of summing them as zero', () => {
      expect(sql).toContain('t.base_amount is null')
      expect(sql).toContain('unconverted_count integer')
      // Every sum is guarded, so a null can never be coerced into a total.
      expect(sql).not.toMatch(/sum\(coalesce\(t\.base_amount/)
    })

    it('returns money as text, so PostgREST cannot round it through a double', () => {
      expect(sql).toContain('cleared_total text')
      expect(sql).toContain('pending_total text')
      expect(sql).toContain('::numeric(20, 4)::text')
    })

    it('grants EXECUTE to authenticated only', () => {
      expect(sql).toContain(
        'revoke execute on function public.summarize_essential_spend(uuid, date, date) from public',
      )
      expect(sql).toContain(
        'revoke execute on function public.summarize_essential_spend(uuid, date, date) from anon',
      )
      expect(sql).toContain(
        'grant execute on function public.summarize_essential_spend(uuid, date, date) to authenticated',
      )
    })

    it('computes no product formula — no average, no target, no deficit', () => {
      expect(sql).not.toMatch(/\/\s*3\b/)
      expect(sql).not.toContain('emergency_months')
      expect(sql).not.toContain('target_amount')
    })
  })

  describe('the emergency-fund currency trigger', () => {
    it('exists on savings_goals, before insert and before the three risky updates', () => {
      expect(sql).toContain('create or replace function public.check_emergency_fund_currency()')
      expect(sql).toContain('create trigger savings_goals_emergency_currency')
      expect(sql).toContain(
        'before insert or update of household_id, goal_type, currency',
      )
      expect(sql).toContain('on public.savings_goals')
    })

    it('is security invoker with a pinned search_path too', () => {
      const fn = sql.slice(sql.indexOf('check_emergency_fund_currency'))
      expect(fn).toContain('security invoker')
      expect(fn).toContain("set search_path = ''")
    })

    it('only applies to emergency funds', () => {
      expect(sql).toContain("new.goal_type is distinct from 'emergency_fund'")
    })

    it('compares against the household base currency', () => {
      expect(sql).toContain('new.currency is distinct from v_base_currency')
    })

    it('lets an already-mismatched legacy row stay exactly as it is', () => {
      expect(sql).toContain("tg_op = 'update'")
      expect(sql).toContain('old.currency = new.currency')
      expect(sql).toContain('old.household_id = new.household_id')
    })

    it('never converts, rewrites or deletes a goal row', () => {
      const fn = raw.slice(raw.indexOf('check_emergency_fund_currency')).toLowerCase()
      expect(fn).not.toContain('update public.savings_goals')
      expect(fn).not.toContain('delete from public.savings_goals')
      expect(fn).not.toMatch(/new\.currency\s*:=/)
      expect(fn).not.toMatch(/new\.target_amount\s*:=/)
    })
  })

  describe('what this migration must NOT touch', () => {
    it.each([
      'transactions', 'accounts', 'categories', 'households', 'budget_periods',
      'debt_details', 'reconciliation_items', 'statement_transaction_matches',
    ])('does not alter public.%s', (table) => {
      expect(sql).not.toContain(`alter table public.${table}`)
    })

    it('drops nothing but its own trigger', () => {
      const drops = sql.match(/drop\s+\w+/g) ?? []
      expect(drops).toEqual(['drop trigger'])
    })

    it('adds no row-level security policy of its own', () => {
      expect(sql).not.toContain('create policy')
      expect(sql).not.toContain('drop policy')
    })
  })
})
