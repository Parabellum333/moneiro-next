import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Premium 1.0 Gate 9b-e-f-b — Today's bounded 6+1 read, against a mocked
 * PostgREST boundary.
 *
 * What matters here is the exact SHAPE of the call — the limit, the absence of
 * a cursor, the absence of any active filter — and the exact handling of the
 * sentinel row, because those four together are the whole contract that keeps
 * Today from silently becoming a second paginated surface.
 */

const rpc = vi.hoisted(() => vi.fn())

vi.mock('@/lib/supabase/client', () => ({
  getSupabaseClient: () => ({ rpc }),
}))

const { listRecentTransactions, TODAY_RECENT_FILTERS } = await import('./todayTransactionsService')
const { RECENT_TRANSACTIONS_LIMIT } = await import('./todayModel')

const HOUSEHOLD = '11111111-1111-4111-8111-111111111111'

/** A row exactly as the RPC returns it: every money value a decimal STRING. */
function row(n: number) {
  const id = `2222${String(n).padStart(4, '0')}-2222-4222-8222-222222222222`
  return {
    id,
    type: 'expense',
    status: 'cleared',
    source: 'manual',
    account_id: '33333333-3333-4333-8333-333333333333',
    category_id: null,
    amount: '10.5000',
    currency: 'RON',
    to_account_id: null,
    to_amount: null,
    to_currency: null,
    merchant: `Merchant ${n}`,
    description: null,
    occurred_at: '2026-08-18',
    created_at: `2026-08-18T10:0${n % 10}:00Z`,
    base_amount: '10.5000',
    is_archived: false,
  }
}

const rows = (count: number) => Array.from({ length: count }, (_, i) => row(i))

function resolve(data: unknown) {
  rpc.mockResolvedValue({ data, error: null })
}

beforeEach(() => {
  rpc.mockReset()
})

describe('listRecentTransactions — the call it makes', () => {
  it('calls list_transactions_page and nothing else', async () => {
    resolve([])
    await listRecentTransactions(HOUSEHOLD)
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc.mock.calls[0]![0]).toBe('list_transactions_page')
  })

  it('asks for exactly the display limit, which is 6', async () => {
    resolve([])
    await listRecentTransactions(HOUSEHOLD)
    expect(RECENT_TRANSACTIONS_LIMIT).toBe(6)
    expect(rpc.mock.calls[0]![1].p_limit).toBe(6)
  })

  it('sends no cursor at all — Today has no second page', async () => {
    resolve([])
    await listRecentTransactions(HOUSEHOLD)
    const args = rpc.mock.calls[0]![1]
    expect(args.p_cursor_occurred_at).toBeNull()
    expect(args.p_cursor_created_at).toBeNull()
    expect(args.p_cursor_id).toBeNull()
  })

  it('sends no ACTIVE filter — Today is not a saved view', async () => {
    resolve([])
    await listRecentTransactions(HOUSEHOLD)
    const args = rpc.mock.calls[0]![1]
    expect(args.p_account_id).toBeNull()
    expect(args.p_category_id).toBeNull()
    expect(args.p_without_category).toBe(false)
    expect(args.p_type).toBeNull()
    expect(args.p_currency).toBeNull()
    expect(args.p_date_from).toBeNull()
    expect(args.p_date_to).toBeNull()
  })

  it('scopes the read to the household it was given', async () => {
    resolve([])
    await listRecentTransactions(HOUSEHOLD)
    expect(rpc.mock.calls[0]![1].p_household_id).toBe(HOUSEHOLD)
  })

  it('exposes the no-filter constant as frozen, so no caller can arm a filter', () => {
    expect(Object.isFrozen(TODAY_RECENT_FILTERS)).toBe(true)
    expect(TODAY_RECENT_FILTERS).toEqual({
      accountId: null,
      categoryId: null,
      withoutCategory: false,
      type: null,
      currency: null,
      from: null,
      to: null,
      // Gate 9b-e-g added search to the shared shape; Today never searches.
      search: null,
    })
  })
})

describe('listRecentTransactions — the sentinel', () => {
  it('reports an empty household as empty, never as truncated', async () => {
    resolve([])
    const result = await listRecentTransactions(HOUSEHOLD)
    expect(result.items).toEqual([])
    expect(result.hasMore).toBe(false)
  })

  it.each([1, 2, 3, 4, 5])('returns all %i rows below the limit with hasMore false', async (n) => {
    resolve(rows(n))
    const result = await listRecentTransactions(HOUSEHOLD)
    expect(result.items).toHaveLength(n)
    expect(result.hasMore).toBe(false)
  })

  it('treats exactly the limit as COMPLETE — six rows and no seventh is not "more"', async () => {
    resolve(rows(6))
    const result = await listRecentTransactions(HOUSEHOLD)
    expect(result.items).toHaveLength(6)
    expect(result.hasMore).toBe(false)
  })

  it('drops the seventh row and reports hasMore', async () => {
    const seven = rows(7)
    resolve(seven)
    const result = await listRecentTransactions(HOUSEHOLD)
    expect(result.items).toHaveLength(6)
    expect(result.hasMore).toBe(true)
    // The sentinel is a boundary marker, not content: it must never be shown.
    expect(result.items.map((r) => r.id)).not.toContain(seven[6]!.id)
  })

  it('still shows at most the limit if the database ever returned more', async () => {
    // The RPC clamps to `limit + 1`, so this cannot happen — but the client
    // must not be the thing that decides it is safe to render nine rows.
    resolve(rows(9))
    const result = await listRecentTransactions(HOUSEHOLD)
    expect(result.items).toHaveLength(6)
    expect(result.hasMore).toBe(true)
  })

  it('keeps created_at and id, the two coordinates that make the order total', async () => {
    resolve(rows(2))
    const result = await listRecentTransactions(HOUSEHOLD)
    for (const item of result.items) {
      expect(typeof item.created_at).toBe('string')
      expect(item.created_at.length).toBeGreaterThan(0)
      expect(typeof item.id).toBe('string')
    }
  })

  it('preserves the database order rather than re-sorting in the browser', async () => {
    const three = rows(3)
    resolve(three)
    const result = await listRecentTransactions(HOUSEHOLD)
    expect(result.items.map((r) => r.id)).toEqual(three.map((r) => r.id))
  })
})

describe('listRecentTransactions — refusals', () => {
  it('rejects money that arrived as a JavaScript number', async () => {
    resolve([{ ...row(0), amount: 10.5 }])
    await expect(listRecentTransactions(HOUSEHOLD)).rejects.toThrow(/unexpected shape/)
  })

  it('rejects a row with no created_at — no cursor coordinate, no total order', async () => {
    const { created_at: _omitted, ...withoutCreatedAt } = row(0)
    resolve([withoutCreatedAt])
    await expect(listRecentTransactions(HOUSEHOLD)).rejects.toThrow(/unexpected shape/)
  })

  it('propagates an RPC error instead of rendering as "no transactions yet"', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'permission denied' } })
    await expect(listRecentTransactions(HOUSEHOLD)).rejects.toMatchObject({
      message: 'permission denied',
    })
  })
})
