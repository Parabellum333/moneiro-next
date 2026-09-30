import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'

/**
 * Premium 1.0 Gate 9b-e-f-b — Today's recent-transactions hook.
 *
 * The properties asserted here are the ones the service test cannot reach: the
 * key's shape (which is what makes the existing finance invalidation refresh
 * this query for free), the household gate, and the guarantee that Today did
 * NOT quietly become a second paginated surface.
 */
const state = vi.hoisted(() => ({
  householdId: 'hh-1' as string | undefined,
  calls: [] as { householdId: string; limit: number | undefined }[],
  result: { items: [] as unknown[], hasMore: false } as
    | { items: unknown[]; hasMore: boolean }
    | 'error'
    | 'pending',
}))

vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => ({ data: state.householdId }),
}))

vi.mock('./todayTransactionsService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./todayTransactionsService')>()
  return {
    ...actual,
    listRecentTransactions: (householdId: string, limit?: number) => {
      state.calls.push({ householdId, limit })
      if (state.result === 'error') return Promise.reject(new Error('read failed'))
      // A read that never settles, for asserting what is on screen WHILE the
      // new household is still loading.
      if (state.result === 'pending') return new Promise(() => {})
      return Promise.resolve(state.result)
    },
  }
})

const { useTodayTransactions, todayRecentQueryKey } = await import('./useTodayTransactions')
const { RECENT_TRANSACTIONS_LIMIT } = await import('./todayModel')

const row = (id: string) => ({ id, merchant: `Merchant ${id}` })

function wrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
  }
}

function newClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  })
}

beforeEach(() => {
  state.householdId = 'hh-1'
  state.calls = []
  state.result = { items: [], hasMore: false }
})

describe('useTodayTransactions — the query key', () => {
  it('sits under the shared transactions prefix, so useInvalidateFinance reaches it', () => {
    expect(todayRecentQueryKey('hh-1')[0]).toBe('transactions')
  })

  it('carries the household and the limit', () => {
    expect(todayRecentQueryKey('hh-1')).toEqual(['transactions', 'hh-1', 'today-recent', 6])
    expect(RECENT_TRANSACTIONS_LIMIT).toBe(6)
  })

  it('is stable across calls with the same household', () => {
    expect(todayRecentQueryKey('hh-1')).toEqual(todayRecentQueryKey('hh-1'))
  })

  it('is DISTINCT from the Money pagination key, so neither can read the other cache entry', async () => {
    const { transactionsPageQueryKey } = await import('@/features/money/useTransactionsPage')
    const money = transactionsPageQueryKey('hh-1', {
      accountId: null,
      categoryId: null,
      withoutCategory: false,
      type: null,
      currency: null,
      from: null,
      to: null,
      search: null,
    })
    expect(JSON.stringify(todayRecentQueryKey('hh-1'))).not.toBe(JSON.stringify(money))
  })

  it('separates households', () => {
    expect(todayRecentQueryKey('hh-1')).not.toEqual(todayRecentQueryKey('hh-2'))
  })
})

describe('useTodayTransactions — the household gate', () => {
  it('issues no request at all while the household is unknown', async () => {
    state.householdId = undefined
    const client = newClient()
    const { result } = renderHook(() => useTodayTransactions(), { wrapper: wrapper(client) })

    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(state.calls).toHaveLength(0)
    // Pending, not empty: "we do not know yet" is not "there is nothing".
    expect(result.current.isLoading).toBe(true)
    expect(result.current.items).toEqual([])
  })

  it('reads exactly the household it was given', async () => {
    state.result = { items: [row('t1')], hasMore: false }
    const client = newClient()
    const { result } = renderHook(() => useTodayTransactions(), { wrapper: wrapper(client) })
    await waitFor(() => expect(result.current.items).toHaveLength(1))
    expect(state.calls[0]!.householdId).toBe('hh-1')
  })
})

describe('useTodayTransactions — results', () => {
  it('surfaces the items and the measured hasMore', async () => {
    state.result = { items: [row('t1'), row('t2')], hasMore: true }
    const client = newClient()
    const { result } = renderHook(() => useTodayTransactions(), { wrapper: wrapper(client) })
    await waitFor(() => expect(result.current.isLoading).toBe(false))
    expect(result.current.items).toHaveLength(2)
    expect(result.current.hasMore).toBe(true)
  })

  it('reports a failure as an error with no rows, never as an empty household', async () => {
    state.result = 'error'
    const client = newClient()
    const { result } = renderHook(() => useTodayTransactions(), { wrapper: wrapper(client) })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.items).toEqual([])
    expect(result.current.hasMore).toBe(false)
  })
})

describe('useTodayTransactions — invalidation and household switching', () => {
  it('refetches when the shared transactions prefix is invalidated', async () => {
    state.result = { items: [row('t1')], hasMore: false }
    const client = newClient()
    const { result } = renderHook(() => useTodayTransactions(), { wrapper: wrapper(client) })
    await waitFor(() => expect(result.current.items).toHaveLength(1))
    expect(state.calls).toHaveLength(1)

    // Exactly what `useInvalidateFinance()` does after a create/edit/archive.
    state.result = { items: [row('t1'), row('t2')], hasMore: false }
    await client.invalidateQueries({ queryKey: ['transactions'] })

    await waitFor(() => expect(result.current.items).toHaveLength(2))
    expect(state.calls.length).toBeGreaterThan(1)
  })

  it('never shows the previous household rows under a new household', async () => {
    state.result = { items: [row('old-1'), row('old-2')], hasMore: true }
    const client = newClient()
    const { result, rerender } = renderHook(() => useTodayTransactions(), {
      wrapper: wrapper(client),
    })
    await waitFor(() => expect(result.current.items).toHaveLength(2))

    // The switch, with the new household's read still in flight. Nothing sets
    // `placeholderData`, so this must render as loading — showing the previous
    // household's transactions under a new household's name is the one failure
    // mode that would be both invisible and serious.
    state.householdId = 'hh-2'
    state.result = 'pending'
    rerender()

    await waitFor(() => expect(result.current.isLoading).toBe(true))
    expect(result.current.items).toEqual([])
    expect(result.current.hasMore).toBe(false)
    expect(state.calls.at(-1)!.householdId).toBe('hh-2')
  })
})

describe('useTodayTransactions — it is NOT a paginated surface', () => {
  it('exposes no cursor, no page list and no fetchNextPage', async () => {
    state.result = { items: [row('t1')], hasMore: true }
    const client = newClient()
    const { result } = renderHook(() => useTodayTransactions(), { wrapper: wrapper(client) })
    await waitFor(() => expect(result.current.items).toHaveLength(1))

    const surface = result.current as unknown as Record<string, unknown>
    expect(Object.keys(surface).sort()).toEqual([
      'hasMore',
      'hasStaleError',
      'isError',
      'isLoading',
      'items',
      'retry',
    ])
    expect(surface.fetchNextPage).toBeUndefined()
    expect(surface.pages).toBeUndefined()
  })

  it('writes a plain cache entry, not an infinite-query pages structure', async () => {
    state.result = { items: [row('t1')], hasMore: true }
    const client = newClient()
    const { result } = renderHook(() => useTodayTransactions(), { wrapper: wrapper(client) })
    await waitFor(() => expect(result.current.items).toHaveLength(1))

    const cached = client.getQueryData(todayRecentQueryKey('hh-1')) as Record<string, unknown>
    expect(cached.pages).toBeUndefined()
    expect(cached.pageParams).toBeUndefined()
    expect(cached.items).toBeDefined()
  })

  it('makes exactly ONE read for one render — there is no second page to fetch', async () => {
    state.result = { items: [row('t1')], hasMore: true }
    const client = newClient()
    const { result } = renderHook(() => useTodayTransactions(), { wrapper: wrapper(client) })
    await waitFor(() => expect(result.current.items).toHaveLength(1))
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(state.calls).toHaveLength(1)
  })
})
