import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Premium 1.0 Gate 9b-e-b — the ledger page read, asserted at the RPC boundary.
 *
 * The SQL contract itself (ordering, UNION ALL, cursor validation, RLS) is
 * proved against real PostgreSQL in
 * `supabase/tests/ledger_keyset_pagination.test.sql`. Nothing here pretends to
 * re-prove it: these tests cover what the CLIENT is responsible for — the exact
 * arguments it sends, the sentinel it drops, and its refusal to turn a failure
 * into an empty history.
 */

interface RecordedCall {
  fn: string
  args: Record<string, unknown>
}

const captured = vi.hoisted(() => ({
  calls: [] as RecordedCall[],
  rows: [] as unknown[],
  error: null as { message: string } | null,
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    rpc: (fn: string, args: Record<string, unknown>) => {
      captured.calls.push({ fn, args })
      return Promise.resolve({ data: captured.rows, error: captured.error })
    },
  }),
}))

const { cursorAfter, listAccountLedgerPage } = await import('./ledgerService')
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
  captured.calls = []
  captured.rows = []
  captured.error = null
})

const only = () => {
  expect(captured.calls).toHaveLength(1)
  return captured.calls[0]!
}

describe('listAccountLedgerPage — what the client sends', () => {
  it('calls the account-scoped RPC, never a household-wide table read', async () => {
    await listAccountLedgerPage('hh-1', 'acc-1')
    expect(only().fn).toBe('list_account_ledger_page')
  })

  it('passes the household and the account explicitly', async () => {
    await listAccountLedgerPage('hh-1', 'acc-1')
    expect(only().args.p_household_id).toBe('hh-1')
    expect(only().args.p_account_id).toBe('acc-1')
  })

  it('asks for the cap; the database adds the sentinel row itself', async () => {
    await listAccountLedgerPage('hh-1', 'acc-1')
    expect(only().args.p_limit).toBe(LEDGER_QUERY_LIMIT)
  })

  it('sends a NULL cursor for the first page', async () => {
    await listAccountLedgerPage('hh-1', 'acc-1')
    expect(only().args.p_cursor_occurred_at).toBeNull()
    expect(only().args.p_cursor_created_at).toBeNull()
    expect(only().args.p_cursor_id).toBeNull()
  })

  it('sends all three cursor coordinates together for a later page', async () => {
    await listAccountLedgerPage('hh-1', 'acc-1', {
      occurredAt: '2026-03-01',
      createdAt: '2026-03-01T00:00:00.000Z',
      id: 'tx-9',
    })
    // A partial cursor would be refused by the function; the client never
    // constructs one, because the type has no optional field.
    expect(only().args.p_cursor_occurred_at).toBe('2026-03-01')
    expect(only().args.p_cursor_created_at).toBe('2026-03-01T00:00:00.000Z')
    expect(only().args.p_cursor_id).toBe('tx-9')
  })
})

describe('cursorAfter — the next page starts after the last REAL row', () => {
  it('takes all three coordinates from the last row', () => {
    const cursor = cursorAfter([
      row({ id: 'a', occurred_at: '2026-03-02' }),
      row({ id: 'b', occurred_at: '2026-03-01', created_at: '2026-03-01T08:00:00.000Z' }),
    ] as never)
    expect(cursor).toEqual({
      occurredAt: '2026-03-01',
      createdAt: '2026-03-01T08:00:00.000Z',
      id: 'b',
    })
  })

  it('is null for an empty page, so there is nothing to page from', () => {
    expect(cursorAfter([])).toBeNull()
  })
})

describe('listAccountLedgerPage — truncation is measured, never guessed', () => {
  it('a full page WITHOUT a sentinel is complete', async () => {
    captured.rows = Array.from({ length: LEDGER_QUERY_LIMIT }, (_, i) => row({ id: `tx-${i}` }))
    const list = await listAccountLedgerPage('hh-1', 'acc-1')
    expect(list.loadedCount).toBe(LEDGER_QUERY_LIMIT)
    expect(list.isTruncated).toBe(false)
  })

  it('one row beyond the cap IS truncated, and the sentinel is dropped', async () => {
    captured.rows = Array.from({ length: LEDGER_QUERY_LIMIT + 1 }, (_, i) => row({ id: `tx-${i}` }))
    const list = await listAccountLedgerPage('hh-1', 'acc-1')
    expect(list.rows).toHaveLength(LEDGER_QUERY_LIMIT)
    expect(list.isTruncated).toBe(true)
    // The dropped row is the LAST one — the cursor must come from the last row
    // that is actually shown, not from the sentinel.
    expect(list.rows.at(-1)?.id).toBe(`tx-${LEDGER_QUERY_LIMIT - 1}`)
  })

  it('carries rows and truncation together', async () => {
    captured.rows = [row()]
    const list = await listAccountLedgerPage('hh-1', 'acc-1')
    expect(Object.keys(list).sort()).toEqual(['isTruncated', 'limit', 'loadedCount', 'rows'])
  })

  it('an empty account returns an empty, untruncated page', async () => {
    const list = await listAccountLedgerPage('hh-1', 'acc-1')
    expect(list.rows).toEqual([])
    expect(list.isTruncated).toBe(false)
  })
})

describe('listAccountLedgerPage — a failure is never an empty history', () => {
  it('propagates the error instead of returning zero rows', async () => {
    captured.error = { message: 'not a member of this household' }
    await expect(listAccountLedgerPage('hh-1', 'acc-1')).rejects.toBeDefined()
  })

  it('rejects a row of an unexpected shape rather than modelling it', async () => {
    captured.rows = [row(), { id: 'broken' }]
    await expect(listAccountLedgerPage('hh-1', 'acc-1')).rejects.toThrow(/unexpected shape/)
  })
})
