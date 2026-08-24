import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { StructuralFilters } from './transactionFilters'
import type { PagedTransaction } from './transactionsPageService'

/**
 * Premium 1.0 Gate 9b-e-e-b — the transactions page read, at the RPC boundary.
 *
 * The SQL contract (ordering, cursor validation, filters, transfer identity,
 * RLS, household isolation) is proved against real PostgreSQL in
 * `supabase/tests/transactions_keyset_pagination.test.sql`. Nothing here
 * re-proves it. These cover what the CLIENT owns: the exact arguments it
 * sends, the sentinel it drops, the shapes it refuses, and its refusal to turn
 * a failure into "nothing matches".
 */
interface RecordedCall {
  fn: string
  args: Record<string, unknown>
}

const captured = vi.hoisted(() => ({
  calls: [] as RecordedCall[],
  data: null as unknown,
  error: null as { message: string } | null,
}))

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({
    rpc: (fn: string, args: Record<string, unknown>) => {
      captured.calls.push({ fn, args })
      return Promise.resolve({ data: captured.data, error: captured.error })
    },
  }),
}))

const {
  cursorAfter,
  isTransactionRow,
  listArchivedTransactionsPage,
  listTransactionCurrencies,
  listTransactionsPage,
} = await import('./transactionsPageService')

const NO_FILTERS: StructuralFilters = {
  accountId: null,
  categoryId: null,
  withoutCategory: false,
  type: null,
  currency: null,
  from: null,
  to: null,
  search: null,
}

const row = (over: Record<string, unknown> = {}) => ({
  id: '11111111-1111-4111-8111-111111111111',
  type: 'expense',
  status: 'cleared',
  source: 'manual',
  account_id: '22222222-2222-4222-8222-222222222222',
  category_id: '33333333-3333-4333-8333-333333333333',
  amount: '100.0000',
  currency: 'RON',
  to_account_id: null,
  to_amount: null,
  to_currency: null,
  merchant: 'Kaufland',
  description: null,
  occurred_at: '2026-08-18',
  created_at: '2026-08-18T09:00:00.000Z',
  base_amount: '100.0000',
  is_archived: false,
  ...over,
})

const rows = (n: number) =>
  Array.from({ length: n }, (_, i) =>
    row({ id: `1111111${i % 10}-1111-4111-8111-11111111111${i % 10}`, description: `row ${i}` }),
  )

describe('listTransactionsPage', () => {
  beforeEach(() => {
    captured.calls = []
    captured.data = [row()]
    captured.error = null
  })

  it('sends every parameter the RPC declares', async () => {
    await listTransactionsPage('hh-1', NO_FILTERS)
    expect(captured.calls[0]!.fn).toBe('list_transactions_page')
    expect(captured.calls[0]!.args).toEqual({
      p_household_id: 'hh-1',
      p_limit: 100,
      p_cursor_occurred_at: null,
      p_cursor_created_at: null,
      p_cursor_id: null,
      p_account_id: null,
      p_category_id: null,
      p_without_category: false,
      p_type: null,
      p_currency: null,
      p_date_from: null,
      p_date_to: null,
      p_search: null,
    })
  })

  it('sends all three cursor coordinates together', async () => {
    await listTransactionsPage('hh-1', NO_FILTERS, {
      occurredAt: '2026-08-01',
      createdAt: '2026-08-01T09:00:00.000Z',
      id: 'abc',
    })
    const args = captured.calls[0]!.args
    expect(args.p_cursor_occurred_at).toBe('2026-08-01')
    expect(args.p_cursor_created_at).toBe('2026-08-01T09:00:00.000Z')
    expect(args.p_cursor_id).toBe('abc')
  })

  it('sends each filter verbatim', async () => {
    await listTransactionsPage('hh-1', {
      accountId: 'acc-1',
      categoryId: 'cat-1',
      withoutCategory: false,
      type: 'transfer',
      currency: 'EUR',
      from: '2026-01-01',
      to: '2026-12-31',
      search: 'kaufland',
    })
    const args = captured.calls[0]!.args
    expect(args.p_account_id).toBe('acc-1')
    expect(args.p_category_id).toBe('cat-1')
    expect(args.p_type).toBe('transfer')
    expect(args.p_currency).toBe('EUR')
    expect(args.p_date_from).toBe('2026-01-01')
    expect(args.p_date_to).toBe('2026-12-31')
  })

  it('sends without-category as its own flag', async () => {
    await listTransactionsPage('hh-1', { ...NO_FILTERS, withoutCategory: true })
    expect(captured.calls[0]!.args.p_without_category).toBe(true)
    expect(captured.calls[0]!.args.p_category_id).toBeNull()
  })

  it('sends NO offset, range or count parameter', async () => {
    await listTransactionsPage('hh-1', NO_FILTERS)
    // Matched per WORD: `p_account_id` legitimately contains the letters of
    // "count", and a substring test would flag it.
    const keys = Object.keys(captured.calls[0]!.args)
    const offending = keys.filter((k) => /(^|_)(offset|range|count|total|page)(_|$)/i.test(k))
    expect(offending).toEqual([])
  })

  it('drops the sentinel and reports truncation', async () => {
    captured.data = rows(101)
    const page = await listTransactionsPage('hh-1', NO_FILTERS)
    expect(page.rows).toHaveLength(100)
    expect(page.isTruncated).toBe(true)
  })

  it('reports a full page WITHOUT a sentinel as complete', async () => {
    captured.data = rows(100)
    const page = await listTransactionsPage('hh-1', NO_FILTERS)
    expect(page.rows).toHaveLength(100)
    expect(page.isTruncated).toBe(false)
  })

  it('treats an empty result as a complete empty page', async () => {
    captured.data = []
    const page = await listTransactionsPage('hh-1', NO_FILTERS)
    expect(page.rows).toEqual([])
    expect(page.isTruncated).toBe(false)
  })

  it('propagates an error instead of returning an empty page', async () => {
    // "Nothing matches these filters" and "the request failed" are different
    // facts and must never be rendered the same way.
    captured.error = { message: 'not a member of this household' }
    await expect(listTransactionsPage('hh-1', NO_FILTERS)).rejects.toMatchObject({
      message: 'not a member of this household',
    })
  })

  it('refuses a row of an unexpected shape', async () => {
    captured.data = [row(), { id: 'nope' }]
    await expect(listTransactionsPage('hh-1', NO_FILTERS)).rejects.toThrow(/unexpected shape/)
  })
})

describe('isTransactionRow — money must never arrive as a number', () => {
  it('accepts a well-formed row', () => {
    expect(isTransactionRow(row())).toBe(true)
  })

  it.each(['amount', 'to_amount', 'base_amount'])('REFUSES a numeric %s', (field) => {
    expect(isTransactionRow(row({ [field]: 100 }))).toBe(false)
  })

  it('accepts a null to_amount and base_amount', () => {
    expect(isTransactionRow(row({ to_amount: null, base_amount: null }))).toBe(true)
  })

  it('keeps an exact decimal string a string', () => {
    expect(isTransactionRow(row({ amount: '12345678901234.5678' }))).toBe(true)
  })

  it.each([
    'id', 'type', 'status', 'source', 'account_id', 'amount', 'currency',
    'occurred_at', 'created_at', 'is_archived',
  ])('refuses a row missing %s', (field) => {
    const partial = row()
    delete (partial as Record<string, unknown>)[field]
    expect(isTransactionRow(partial)).toBe(false)
  })

  it('refuses a row without created_at — no cursor could be built', () => {
    expect(isTransactionRow(row({ created_at: '' }))).toBe(false)
  })

  it('refuses an unknown type, status or source', () => {
    expect(isTransactionRow(row({ type: 'refund' }))).toBe(false)
    expect(isTransactionRow(row({ status: 'settled' }))).toBe(false)
    expect(isTransactionRow(row({ source: 'api' }))).toBe(false)
  })

  it('refuses a malformed uuid or currency or date', () => {
    expect(isTransactionRow(row({ id: 'not-a-uuid' }))).toBe(false)
    expect(isTransactionRow(row({ currency: 'RONN' }))).toBe(false)
    expect(isTransactionRow(row({ occurred_at: '18-08-2026' }))).toBe(false)
  })

  it('refuses a non-object', () => {
    expect(isTransactionRow(null)).toBe(false)
    expect(isTransactionRow('row')).toBe(false)
  })
})

describe('listArchivedTransactionsPage', () => {
  beforeEach(() => {
    captured.calls = []
    captured.data = [row({ is_archived: true })]
    captured.error = null
  })

  it('uses the dedicated bounded archived-history RPC', async () => {
    const page = await listArchivedTransactionsPage('hh-1')
    expect(captured.calls[0]).toEqual({
      fn: 'list_archived_transactions_page',
      args: {
        p_household_id: 'hh-1',
        p_limit: 100,
        p_cursor_occurred_at: null,
        p_cursor_created_at: null,
        p_cursor_id: null,
      },
    })
    expect(page.rows).toHaveLength(1)
    expect(page.rows[0]!.is_archived).toBe(true)
  })

  it('refuses an active row on the archived boundary', async () => {
    captured.data = [row({ is_archived: false })]
    await expect(listArchivedTransactionsPage('hh-1')).rejects.toThrow(/unexpected shape/)
  })

  it('keeps keyset sentinel semantics for archived history', async () => {
    captured.data = rows(101).map((value) => ({ ...value, is_archived: true }))
    const page = await listArchivedTransactionsPage('hh-1')
    expect(page.rows).toHaveLength(100)
    expect(page.isTruncated).toBe(true)
  })
})

describe('cursorAfter', () => {
  it('is derived from the LAST real row', () => {
    // `row()` builds a plain object literal, so its string fields widen to
    // `string`; the cast is the test asserting the fixture really is a valid
    // row, which `isTransactionRow` above already proves independently.
    const page = [
      row({ id: 'aaaaaaaa-1111-4111-8111-111111111111', occurred_at: '2026-08-18' }),
      row({ id: 'bbbbbbbb-1111-4111-8111-111111111111', occurred_at: '2026-08-01', created_at: '2026-08-01T09:00:00.000Z' }),
    ] as unknown as PagedTransaction[]
    expect(cursorAfter(page)).toEqual({
      occurredAt: '2026-08-01',
      createdAt: '2026-08-01T09:00:00.000Z',
      id: 'bbbbbbbb-1111-4111-8111-111111111111',
    })
  })

  it('is null for an empty page', () => {
    expect(cursorAfter([])).toBeNull()
  })

  it('always carries all three coordinates', () => {
    const c = cursorAfter([row()] as unknown as PagedTransaction[])!
    expect(Object.keys(c).sort()).toEqual(['createdAt', 'id', 'occurredAt'])
  })
})

describe('listTransactionCurrencies', () => {
  beforeEach(() => {
    captured.calls = []
    captured.error = null
  })

  it('asks the household-scoped function, not the loaded rows', async () => {
    captured.data = [{ currency: 'EUR' }, { currency: 'RON' }]
    const codes = await listTransactionCurrencies('hh-1')
    expect(captured.calls[0]!.fn).toBe('list_transaction_currencies')
    expect(captured.calls[0]!.args).toEqual({ p_household_id: 'hh-1' })
    expect(codes).toEqual(['EUR', 'RON'])
  })

  it('accepts a bare string row shape too', async () => {
    captured.data = ['EUR', 'RON']
    expect(await listTransactionCurrencies('hh-1')).toEqual(['EUR', 'RON'])
  })

  it('refuses a malformed code', async () => {
    captured.data = [{ currency: 'euro' }]
    await expect(listTransactionCurrencies('hh-1')).rejects.toThrow(/unexpected shape/)
  })

  it('propagates an error', async () => {
    captured.data = []
    captured.error = { message: 'not a member of this household' }
    await expect(listTransactionCurrencies('hh-1')).rejects.toMatchObject({
      message: 'not a member of this household',
    })
  })
})
