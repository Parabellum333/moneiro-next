import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { LedgerCursor } from './ledgerService'

/**
 * Premium 1.0 Gate 9b-e-b — the paginated ledger hook.
 *
 * The properties here are the ones neither the SQL tests nor the service tests
 * can reach: that the next cursor comes from the last real row, that a
 * next-page failure does not destroy the pages already loaded, and that the
 * existing finance invalidation resets the whole thing to page one.
 */

const state = vi.hoisted(() => ({
  householdId: 'hh-1' as string | undefined,
  calls: [] as { accountId: string; cursor: LedgerCursor | null }[],
  /** Pages keyed by call index, so a test can make exactly one of them fail. */
  pages: [] as ({ rows: unknown[]; isTruncated: boolean } | 'error')[],
}))

vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => ({ data: state.householdId }),
}))

vi.mock('./ledgerService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./ledgerService')>()
  return {
    ...actual,
    listAccountLedgerPage: (
      _householdId: string,
      accountId: string,
      cursor: LedgerCursor | null,
    ) => {
      const index = state.calls.length
      state.calls.push({ accountId, cursor })
      const page = state.pages[index]
      if (page === 'error' || page === undefined) {
        return Promise.reject(new Error('page failed'))
      }
      return Promise.resolve({
        rows: page.rows,
        limit: 100,
        loadedCount: page.rows.length,
        isTruncated: page.isTruncated,
      })
    },
  }
})

const { useAccountLedger } = await import('./useLedger')

const row = (id: string, occurredAt = '2026-03-01', createdAt = '2026-03-01T00:00:00.000Z') => ({
  id,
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
  occurred_at: occurredAt,
  created_at: createdAt,
  base_amount: null,
  is_archived: false,
})

// Neither parameter has a default: passing `undefined` explicitly to a
// defaulted parameter silently restores the default, and the gating tests would
// then pass while proving nothing.
function setup(accountId?: string, householdId?: string) {
  const resolvedAccount = arguments.length > 0 ? accountId : 'acc-1'
  state.householdId = arguments.length > 1 ? householdId : 'hh-1'
  state.calls = []
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
  const hook = renderHook(() => useAccountLedger(resolvedAccount), { wrapper })
  return { client, hook }
}

describe('useAccountLedger — gating', () => {
  it('does not run without an account', async () => {
    state.pages = [{ rows: [row('a')], isTruncated: false }]
    setup(undefined)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(state.calls).toHaveLength(0)
  })

  it('does not run without a household', async () => {
    state.pages = [{ rows: [row('a')], isTruncated: false }]
    setup('acc-1', undefined)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(state.calls).toHaveLength(0)
  })
})

describe('useAccountLedger — paging', () => {
  it('loads the first page with a NULL cursor', async () => {
    state.pages = [{ rows: [row('a')], isTruncated: false }]
    const { hook } = setup()
    await waitFor(() => expect(hook.result.current.loadedCount).toBe(1))
    expect(state.calls[0]).toEqual({ accountId: 'acc-1', cursor: null })
  })

  it('a complete first page offers no next page', async () => {
    state.pages = [{ rows: [row('a')], isTruncated: false }]
    const { hook } = setup()
    await waitFor(() => expect(hook.result.current.loadedCount).toBe(1))
    expect(hook.result.current.hasNextPage).toBe(false)
    expect(hook.result.current.isComplete).toBe(true)
  })

  it('a truncated first page offers a next page', async () => {
    state.pages = [{ rows: [row('a')], isTruncated: true }]
    const { hook } = setup()
    await waitFor(() => expect(hook.result.current.loadedCount).toBe(1))
    expect(hook.result.current.hasNextPage).toBe(true)
    expect(hook.result.current.isComplete).toBe(false)
  })

  it('takes the next cursor from the LAST REAL ROW of the page', async () => {
    state.pages = [
      {
        rows: [row('a', '2026-03-02'), row('b', '2026-03-01', '2026-03-01T08:00:00.000Z')],
        isTruncated: true,
      },
      { rows: [row('c', '2026-02-28')], isTruncated: false },
    ]
    const { hook } = setup()
    await waitFor(() => expect(hook.result.current.hasNextPage).toBe(true))
    act(() => hook.result.current.fetchNextPage())
    await waitFor(() => expect(state.calls).toHaveLength(2))
    expect(state.calls[1]!.cursor).toEqual({
      occurredAt: '2026-03-01',
      createdAt: '2026-03-01T08:00:00.000Z',
      id: 'b',
    })
  })

  it('appends pages in order and reports the total', async () => {
    state.pages = [
      { rows: [row('a'), row('b')], isTruncated: true },
      { rows: [row('c'), row('d')], isTruncated: false },
    ]
    const { hook } = setup()
    await waitFor(() => expect(hook.result.current.hasNextPage).toBe(true))
    act(() => hook.result.current.fetchNextPage())
    await waitFor(() => expect(hook.result.current.loadedCount).toBe(4))
    expect(hook.result.current.rows.map((r) => r.id)).toEqual(['a', 'b', 'c', 'd'])
    expect(hook.result.current.pageCount).toBe(2)
    expect(hook.result.current.isComplete).toBe(true)
  })

  it('de-duplicates defensively by id, keeping the first occurrence', async () => {
    // The keyset is a total order so this cannot happen — but a duplicate
    // reaching the running-balance replay would corrupt a money figure.
    state.pages = [
      { rows: [row('a'), row('b')], isTruncated: true },
      { rows: [row('b'), row('c')], isTruncated: false },
    ]
    const { hook } = setup()
    await waitFor(() => expect(hook.result.current.hasNextPage).toBe(true))
    act(() => hook.result.current.fetchNextPage())
    await waitFor(() => expect(hook.result.current.pageCount).toBe(2))
    expect(hook.result.current.rows.map((r) => r.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('useAccountLedger — failure is scoped to the page that failed', () => {
  it('a FIRST-page failure is a section error', async () => {
    state.pages = ['error']
    const { hook } = setup()
    await waitFor(() => expect(hook.result.current.isError).toBe(true))
    expect(hook.result.current.isNextPageError).toBe(false)
    expect(hook.result.current.rows).toEqual([])
  })

  it('a NEXT-page failure keeps the loaded pages and is reported separately', async () => {
    state.pages = [{ rows: [row('a'), row('b')], isTruncated: true }, 'error']
    const { hook } = setup()
    await waitFor(() => expect(hook.result.current.hasNextPage).toBe(true))
    act(() => hook.result.current.fetchNextPage())
    await waitFor(() => expect(hook.result.current.isNextPageError).toBe(true))

    // The rows already on screen survive the failure.
    expect(hook.result.current.rows.map((r) => r.id)).toEqual(['a', 'b'])
    // …and it is NOT reported as a section error.
    expect(hook.result.current.isError).toBe(false)
  })

  it('a retry re-requests only the failed page, with the same cursor', async () => {
    state.pages = [
      { rows: [row('a', '2026-03-02')], isTruncated: true },
      'error',
      { rows: [row('b', '2026-03-01')], isTruncated: false },
    ]
    const { hook } = setup()
    await waitFor(() => expect(hook.result.current.hasNextPage).toBe(true))
    act(() => hook.result.current.fetchNextPage())
    await waitFor(() => expect(hook.result.current.isNextPageError).toBe(true))

    act(() => hook.result.current.fetchNextPage())
    await waitFor(() => expect(hook.result.current.loadedCount).toBe(2))

    // Three calls: page 1, the failed page 2, the retried page 2 — and the
    // retry used the SAME cursor, so no row was skipped.
    expect(state.calls).toHaveLength(3)
    expect(state.calls[2]!.cursor).toEqual(state.calls[1]!.cursor)
  })
})

describe('useAccountLedger — mutation resets to the first page', () => {
  it('the existing finance invalidation drops back to page one', async () => {
    state.pages = [
      { rows: [row('a')], isTruncated: true },
      { rows: [row('b')], isTruncated: false },
      { rows: [row('a')], isTruncated: true },
    ]
    const { client, hook } = setup()
    await waitFor(() => expect(hook.result.current.hasNextPage).toBe(true))
    act(() => hook.result.current.fetchNextPage())
    await waitFor(() => expect(hook.result.current.pageCount).toBe(2))

    // Exactly what `useInvalidateFinance()` does after every write.
    await act(async () => {
      await client.invalidateQueries({ queryKey: ['transactions'] })
    })

    // Back to a single page — NOT a refetch of both pages with their old,
    // possibly stale cursors.
    await waitFor(() => expect(hook.result.current.pageCount).toBe(1))
    expect(hook.result.current.hasNextPage).toBe(true)
    expect(hook.result.current.rows.map((r) => r.id)).toEqual(['a'])
  })
})
