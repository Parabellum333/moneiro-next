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
    .filter((f) =>
      /finance_core|balances_view_grants|transfer_effective_rate|finance_hardening|finance_fk_indexes|require_household_base_currency/.test(
        f,
      ),
    )
    .map((f) => readFileSync(join(migrationsDir, f), 'utf8'))
    .join('\n')
    .replace(/--[^\n]*/g, '')
    .toLowerCase()
}

/** Reads just the household-bootstrap RLS-recursion fix migration. */
function bootstrapSql(): string {
  const file = readdirSync(migrationsDir).find((f) =>
    /fix_household_bootstrap_rls/.test(f),
  )
  if (!file) throw new Error('bootstrap migration not found')
  return readFileSync(join(migrationsDir, file), 'utf8')
    .replace(/--[^\n]*/g, '')
    .toLowerCase()
}

const sql = allFinanceSql()
const bootstrap = bootstrapSql()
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

describe('finance hardening invariants', () => {
  it('enforces same-household references via composite foreign keys', () => {
    expect(sql).toContain('transactions_account_same_household')
    expect(sql).toContain('transactions_to_account_same_household')
    expect(sql).toContain('transactions_category_same_household')
    expect(sql).toContain('references public.accounts (id, household_id)')
    expect(sql).toContain('references public.categories (id, household_id)')
  })

  it('enforces currency match via composite foreign keys', () => {
    expect(sql).toContain('transactions_account_currency_match')
    expect(sql).toContain('transactions_to_account_currency_match')
    expect(sql).toContain('references public.accounts (id, currency)')
  })

  it('makes tenant identifiers and base currency immutable', () => {
    expect(sql).toContain('forbid_household_change')
    expect(sql).toContain('household_id is immutable')
    expect(sql).toContain('guard_base_currency_change')
  })

  it('separates the two rate meanings', () => {
    expect(sql).toContain('transfer_exchange_rate')
    // The old transfer trigger that overwrote exchange_rate is removed.
    expect(sql).toContain(
      'drop trigger if exists transactions_set_transfer_rate',
    )
    expect(sql).toContain('set_transaction_rates')
  })

  it('defines liability semantics', () => {
    expect(sql).toContain('is_liability')
    expect(sql).toContain('accounts_liability_by_type')
    expect(sql).toContain('set_account_liability')
  })

  it('locks down transaction_splits writes (SELECT only)', () => {
    expect(sql).toContain('revoke insert, update on public.transaction_splits')
  })

  it('adds household base currency with an ISO 4217 check', () => {
    expect(sql).toContain('households_base_currency_fmt')
  })

  it('indexes every composite foreign key', () => {
    expect(sql).toContain('transactions_account_household_idx')
    expect(sql).toContain('transactions_account_currency_idx')
    expect(sql).toContain('transactions_category_household_idx')
    expect(sql).toContain('transactions_to_account_household_idx')
    expect(sql).toContain('transactions_to_account_currency_idx')
  })
})

describe('household bootstrap RLS-recursion fix', () => {
  it('replaces the INSERT policy without any subquery to households', () => {
    // The recursion cause was the INSERT policy reading households. The DDL body
    // (comments stripped) must recreate the policy and never reference households.
    expect(bootstrap).toContain(
      'create policy household_members_insert on public.household_members',
    )
    const insertPolicy = bootstrap.slice(
      bootstrap.indexOf('create policy household_members_insert'),
      bootstrap.indexOf(';', bootstrap.indexOf('create policy household_members_insert')),
    )
    expect(insertPolicy).not.toContain('households')
    expect(insertPolicy).toContain("role = 'owner'")
    expect(insertPolicy).toContain('user_id = (select auth.uid())')
    expect(insertPolicy).toContain('(select auth.uid()) is not null')
  })

  it('moves ownership validation into a BEFORE INSERT trigger', () => {
    expect(bootstrap).toContain(
      'before insert on public.household_members',
    )
    expect(bootstrap).toContain('check_household_member_bootstrap')
  })

  it('keeps the trigger function SECURITY INVOKER with a fixed empty search_path', () => {
    expect(bootstrap).toContain('security invoker')
    expect(bootstrap).not.toContain('security definer')
    expect(bootstrap).toContain("set search_path = ''")
  })

  it('makes the trigger function not directly callable', () => {
    expect(bootstrap).toContain(
      'revoke all on function public.check_household_member_bootstrap() from public',
    )
    expect(bootstrap).toContain(
      'revoke all on function public.check_household_member_bootstrap() from anon',
    )
    expect(bootstrap).toContain(
      'revoke all on function public.check_household_member_bootstrap() from authenticated',
    )
  })

  it('rejects non-owner, non-self, and unowned-household bootstraps', () => {
    expect(bootstrap).toContain('can only add yourself to a household')
    expect(bootstrap).toContain('only the owner role may be created from the browser')
    expect(bootstrap).toContain('household not found or not owned by the caller')
  })

  it('never disables row level security', () => {
    expect(bootstrap).not.toContain('disable row level security')
    expect(bootstrap).not.toContain('bypassrls')
  })
})

describe('household base currency requirement', () => {
  it('makes households.base_currency NOT NULL', () => {
    expect(sql).toContain(
      'alter column base_currency set not null',
    )
  })

  it('ties a completed profile to all required regional fields', () => {
    expect(sql).toContain('profiles_onboarding_complete_fields')
    expect(sql).toContain('onboarding_completed = false')
  })

  it('refuses household setup for an incomplete profile', () => {
    expect(sql).toContain(
      'profile is incomplete; complete onboarding before creating a household',
    )
  })

  it('refuses a transaction when the household has no base currency', () => {
    expect(sql).toContain(
      'household base currency is required before recording transactions',
    )
  })
})
