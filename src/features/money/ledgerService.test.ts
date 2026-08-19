import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Premium 1.0 Gate 9b-d-a — the ledger read, asserted at the QUERY level.
 *
 * The point of this file is a distinction row-level assertions cannot make:
 * whether the narrowing happened in the DATABASE or in the client afterwards.
 * The ledger's whole reason to exist as its own service is that the
 * household-wide 100-transaction query caps BEFORE any account filter, so
 * filtering it client-side would show a fraction of this account's history and
 * present it as the history.
 *
 * So these tests inspect the query that is built: its scope, its total order,
 * and its `limit + 1` sentinel.
 */

interface Recorded {
  table: string
  select: string
  filters: { op: string; column: string; value: unknown }[]
  or: string[]
  order: { column: string; ascending: boolean }[]
  limit: number | null
}

const captured = vi.hoisted(() => ({
  queries: [] as Recorded[],
  rows: [] as unknown[],
}))

vi.mock('@/lib/supabase/client', () => {
  const makeBuilder = (record: Recorded) => {
    const builder: Record<string, unknown> = {
      select: (select: string) => {
        record.select = select
        return builder
      },
      eq: (column: string, value: unknown) => {
        record.filters.push({ op: 'eq', column, value })
        return builder
      },
      or: (expression: string) => {
        record.or.push(expression)
        return builder
      },
      order: (column: string, opts?: { ascending?: boolean }) => {
        record.order.push({ column, ascending: opts?.ascending !== false })
        return builder
      },
      limit: (n: number) => {
        record.limit = n
        return builder
      },
      returns: () => builder,
      then: (resolve: (value: { data: unknown; error: null }) => unknown) =>
        Promise.resolve({ data: captured.rows, error: null }).then(resolve),
    }
    return builder
  },
  getSupabaseClient = () => ({
    from: (table: string) => {
      const record: Recorded = { table, select: '', filters: [], or: [], order: [], limit: null }
      captured.queries.push(record)
      return makeBuilder(record)
    },
  })
  return { getSupabaseClient }
})

const { listAccountLedger } = await import('./ledgerService')
const { LEDGER_QUERY_LIMIT } = await import('./ledgerContract')

const row = (over: Record<string, unknown> = {}) => ({
  id: 'tx-1',
  type: 'expense',
  status: 'cleared',
  source: 'manual',
  account_id: 'acc-1',
  category_id: null,
  amount: '10.0000',
  currency: 'RON',
  to_account_id: null,
  to_amount: null,
  to_currency: null,
  merchant: null,
  description: null,
  occurred_at: '2026-03-01',
  created_at: '2026-03-01T00:00:00.000Z',
  base_amount: null,
  is_archived: false,
  ...over,
})

beforeEach(() => {
  captured.queries = []
  captured.rows = []
})

const only = () => {
  expect(captured.queries).toHaveLength(1)
  return captured.queries[0]!
}

describe('listAccountLedger — the scope reaches the database', () => {
  it('reads the transactions table', async () => {
    await listAccountLedger('hh-1', 'acc-1')
    expect(only().table).toBe('transactions')
  })

  it('is scoped to the household', async () => {
    await listAccountLedger('hh-1', 'acc-1')
    expect(only().filters).toContainEqual({ op: 'eq', column: 'household_id', value: 'hh-1' })
  })

  it('is scoped to the account — BOTH legs of a transfer', async () => {
    await listAccountLedger('hh-1', 'acc-1')
    // One `or` expression, so an incoming transfer is matched too. Without the
    // `to_account_id` half, money arriving would simply never appear.
    expect(only().or).toEqual(['account_id.eq.acc-1,to_account_id.eq.acc-1'])
  })

  it('excludes archived transactions in the query, not afterwards', async () => {
    await listAccountLedger('hh-1', 'acc-1')
    expect(only().filters).toContainEqual({ op: 'eq', column: 'is_archived', value: false })
  })

  it('selects created_at — the middle key the running balance replays by', async () => {
    await listAccountLedger('hh-1', 'acc-1')
    expect(only().select).toContain('created_at')
  })
})

describe('listAccountLedger — the order is total, so a capped page is stable', () => {
  it('orders newest first, with id as the LAST tiebreaker', async () => {
    await listAccountLedger('hh-1', 'acc-1')
    expect(only().order).toEqual([
      { column: 'occurred_at', ascending: false },
      { column: 'created_at', ascending: false },
      { column: 'id', ascending: false },
    ])
  })
})

describe('listAccountLedger — truncation is measured, never guessed', () => {
  it('asks the database for limit + 1', async () => {
    await listAccountLedger('hh-1', 'acc-1')
    expect(only().limit).toBe(LEDGER_QUERY_LIMIT + 1)
  })

  it('a full page WITHOUT a sentinel is not truncated', async () => {
    captured.rows = Array.from({ length: LEDGER_QUERY_LIMIT }, (_, i) => row({ id: `tx-${i}` }))
    const list = await listAccountLedger('hh-1', 'acc-1')
    expect(list.loadedCount).toBe(LEDGER_QUERY_LIMIT)
    expect(list.isTruncated).toBe(false)
  })

  it('one row beyond the cap IS truncated, and the sentinel is dropped', async () => {
    captured.rows = Array.from({ length: LEDGER_QUERY_LIMIT + 1 }, (_, i) => row({ id: `tx-${i}` }))
    const list = await listAccountLedger('hh-1', 'acc-1')
    expect(list.rows).toHaveLength(LEDGER_QUERY_LIMIT)
    expect(list.loadedCount).toBe(LEDGER_QUERY_LIMIT)
    expect(list.isTruncated).toBe(true)
  })

  it('carries rows and truncation together, so a consumer cannot take one without the other', async () => {
    captured.rows = [row()]
    const list = await listAccountLedger('hh-1', 'acc-1')
    expect(Object.keys(list).sort()).toEqual(['isTruncated', 'limit', 'loadedCount', 'rows'])
  })

  it('an empty account returns an empty, untruncated page', async () => {
    const list = await listAccountLedger('hh-1', 'acc-1')
    expect(list.rows).toEqual([])
    expect(list.isTruncated).toBe(false)
    expect(list.limit).toBe(LEDGER_QUERY_LIMIT)
  })
})
