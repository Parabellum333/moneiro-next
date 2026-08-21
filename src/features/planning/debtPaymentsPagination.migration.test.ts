import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

/**
 * Premium 1.0 Gate 10-b — a static guard on the debt-payment pagination
 * migration.
 *
 * Behaviour is proved against real PostgreSQL in
 * `supabase/tests/debt_payments_keyset_pagination.test.sql` and across real
 * PostgREST in `supabase/tests/rpcWireContract.mjs`. This file guards the
 * things that are properties of the TEXT and would otherwise only be caught by
 * running the whole stack: that the money casts are still there, that nobody
 * has quietly added `security definer`, and that no total count crept in.
 */
const migrationsDir = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../supabase/migrations',
)

function migrationSql(): string {
  const file = readdirSync(migrationsDir).find((f) =>
    f.endsWith('_debt_payments_keyset_pagination.sql'),
  )
  if (!file) throw new Error('debt payments pagination migration not found')
  return readFileSync(join(migrationsDir, file), 'utf8')
}

/** Comments explain the reasoning; only the statements are the contract. */
const sql = migrationSql()
  .replace(/--[^\n]*/g, '')
  .toLowerCase()

describe('the page function', () => {
  it('exists, scoped to ONE debt account rather than a household', () => {
    expect(sql).toContain('create or replace function public.list_debt_payments_page')
    expect(sql).toContain('p_debt_account_id uuid')
  })

  it('defaults to a page size of 20 and caps it in the DATABASE', () => {
    expect(sql).toContain('p_limit integer default 20')
    expect(sql).toContain('least(greatest(coalesce(p_limit, 20), 1), 100)')
  })

  it('asks for limit + 1, so truncation is measured from a sentinel', () => {
    expect(sql).toContain('limit v_limit + 1')
  })

  it('never computes a total count, and never paginates by offset', () => {
    // Scoped to the PAGE function: the summary is allowed to count, that is
    // what it is for. The list must not, because a count is a second scan of
    // the same set for a number that is stale on arrival.
    const page = sql.slice(
      sql.indexOf('create or replace function public.list_debt_payments_page'),
      sql.indexOf('create or replace function public.summarize_debt_payments'),
    )
    expect(page).not.toContain('count(*)')
    expect(page).not.toContain('offset')
  })

  it('orders by the full three-part key, ending in id', () => {
    expect(sql).toContain(
      'order by p.payment_date desc, p.created_at desc, p.id desc',
    )
  })

  it('compares the cursor as a row value, so the keyset is a single position', () => {
    expect(sql).toContain('(p.payment_date, p.created_at, p.id)')
    expect(sql).toContain(
      '< (p_cursor_payment_date, p_cursor_created_at, p_cursor_id)',
    )
  })

  it('refuses a partial cursor instead of degrading the comparison', () => {
    expect(sql).toContain('v_cursor_parts not in (0, 3)')
    expect(sql).toContain("errcode = '22023'")
  })

  it('excludes reversed payments in the query, not after the limit', () => {
    const where = sql.slice(sql.indexOf('from public.debt_payments p'))
    const notArchived = where.indexOf('and not p.is_archived')
    const limit = where.indexOf('limit v_limit + 1')
    expect(notArchived).toBeGreaterThan(-1)
    expect(notArchived).toBeLessThan(limit)
  })
})

describe('the summary function', () => {
  it('exists, so no figure has to be summed from a loaded page', () => {
    expect(sql).toContain('create or replace function public.summarize_debt_payments')
  })

  it('excludes reversed payments from every total', () => {
    const body = sql.slice(sql.indexOf('create or replace function public.summarize_debt_payments'))
    const sums = body.match(/sum\([^)]*\)[^,]*/g) ?? []
    expect(sums.length).toBeGreaterThan(0)
    for (const s of sums) expect(s).toContain('filter (where not p.is_archived)')
  })

  it('still counts them, separately from the totals', () => {
    expect(sql).toContain('count(*) filter (where p.is_archived)')
  })

  it('returns the fulfilled-instalment count the schedule depends on', () => {
    expect(sql).toContain('scheduled_fulfilled_count integer')
    expect(sql).toContain(
      'count(*) filter (where not p.is_archived and p.fulfills_scheduled_payment)',
    )
  })

  it('names the source currency only when there is exactly one', () => {
    expect(sql).toContain('count(distinct p.source_currency) filter (where not p.is_archived) = 1')
    expect(sql).toContain('source_currency_count integer')
  })
})

describe('the money contract — F-9b-e-h-1 must not come back', () => {
  it('casts every amount to numeric(20,4)::text before PostgREST sees it', () => {
    for (const column of [
      'total_source_amount',
      'principal_source_amount',
      'interest_source_amount',
      'fee_source_amount',
      'principal_debt_amount',
    ]) {
      expect(sql).toContain(`p.${column}::numeric(20, 4)::text`)
    }
  })

  it('casts the exchange rate at ITS OWN scale, which is eight, not four', () => {
    expect(sql).toContain('p.transfer_exchange_rate::numeric(20, 8)::text')
    expect(sql).not.toContain('p.transfer_exchange_rate::numeric(20, 4)')
  })

  it('declares every money column of both functions as text', () => {
    const declarations = sql.match(/^\s+\w*(amount|paid|rate)\w*\s+(text|numeric)/gm) ?? []
    expect(declarations.length).toBeGreaterThan(0)
    for (const d of declarations) expect(d).not.toContain('numeric')
  })
})

describe('security shape', () => {
  it('never uses SECURITY DEFINER; both functions are INVOKER with a pinned path', () => {
    expect(sql).not.toContain('security definer')
    // Anchored to the start of a line: `security invoker` also appears inside
    // the functions' COMMENT prose, and prose is not the contract.
    expect((sql.match(/^security invoker$/gm) ?? []).length).toBe(2)
    expect((sql.match(/^set search_path = ''$/gm) ?? []).length).toBe(2)
  })

  it('revokes EXECUTE from PUBLIC and anon and grants it only to authenticated', () => {
    expect((sql.match(/revoke all on function[^;]*from public, anon/g) ?? []).length).toBe(2)
    expect((sql.match(/grant execute on function[^;]*to authenticated/g) ?? []).length).toBe(2)
    expect(sql).not.toMatch(/grant[^;]*to anon/)
  })

  it('checks membership AND that the debt account belongs to that household', () => {
    expect((sql.match(/not a member of this household/g) ?? []).length).toBe(2)
    expect((sql.match(/account does not belong to this household/g) ?? []).length).toBe(2)
    expect((sql.match(/errcode = '42501'/g) ?? []).length).toBe(4)
  })

  it('refuses an unauthenticated caller outright', () => {
    expect((sql.match(/errcode = '28000'/g) ?? []).length).toBe(2)
  })

  it('never disables row level security', () => {
    expect(sql).not.toContain('disable row level security')
    expect(sql).not.toContain('bypassrls')
  })
})

describe('the index', () => {
  it('matches the ORDER BY exactly, so a page is a walk and not a sort', () => {
    expect(sql).toContain('create index if not exists debt_payments_keyset_idx')
    expect(sql).toContain(
      'debt_account_id,\n    payment_date desc,\n    created_at desc,\n    id desc',
    )
  })

  it('drops no pre-existing index', () => {
    expect(sql).not.toContain('drop index')
  })
})
