import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { StructuralFilters } from './transactionFilters'
import type { TransactionCursor } from './transactionsPageService'

/**
 * Premium 1.0 Gate 9b-e-e-b — the paginated transactions hook.
 *
 * The properties here are the ones neither the SQL tests nor the service tests
 * can reach: that the next cursor comes from the last real row, that a
 * next-page failure does not destroy the pages already loaded, that a
 * structural filter change starts a new query at page 1, and — the one that
 * matters most — that the existing finance invalidation performs a real RESET
 * rather than refetching every page with its original, possibly stale, cursor.
 */
const state = vi.hoisted(() => ({
  householdId: 'hh-1' as string | undefined,
  calls: [] as { filters: StructuralFilters; cursor: TransactionCursor | null }[],
  archivedCalls: [] as { cursor: TransactionCursor | null }[],
  /** Pages keyed by call index, so a test can make exactly one of them fail. */
  pages: [] as ({ rows: unknown[]; isTruncated: boolean } | 'error')[],
}))

vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => ({ data: state.householdId }),
}))

vi.mock('./transactionsPageService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./transactionsPageService')>()
  return {
    ...actual,
    listTransactionCurrencies: () => Promise.resolve(['EUR', 'RON']),
    listArchivedTransactionsPage: (
      _householdId: string,
      cursor: TransactionCursor | null,
    ) => {
      const index = state.archivedCalls.length
      state.archivedCalls.push({ cursor })
      const page = state.pages[index]
      if (page === 'error' || page === undefined) return Promise.reject(new Error('page failed'))
      return Promise.resolve({
        rows: page.rows,
        limit: 100,
        loadedCount: page.rows.length,
        isTruncated: page.isTruncated,
      })
    },
    listTransactionsPage: (
      _householdId: string,
      filters: StructuralFilters,
      cursor: TransactionCursor | null,
    ) => {
      const index = state.calls.length
      state.calls.push({ filters, cursor })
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

const { useTransactionsPage, transactionsPageQueryKey } = await import('./useTransactionsPage')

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

const row = (id: string, occurredAt = '2026-08-18', createdAt = '2026-08-18T09:00:00.000Z') => ({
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

function wrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
}

const newClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })

describe('useTransactionsPage', () => {
  beforeEach(() => {
    state.householdId = 'hh-1'
    state.calls = []
    state.archivedCalls = []
    state.pages = [{ rows: [row('a'), row('b')], isTruncated: true }]
  })

  it('loads the first page with no cursor', async () => {
    const { result } = renderHook(() => useTransactionsPage(NO_FILTERS), {
      wrapper: wrapper(newClient()),
    })
    await waitFor(() => expect(result.current.loadedCount).toBe(2))
    expect(state.calls[0]!.cursor).toBeNull()
    expect(result.current.hasNextPage).toBe(true)
    expect(result.current.endReached).toBe(false)
  })

  it('derives the next cursor from the LAST REAL row', async () => {
    state.pages = [
      { rows: [row('a'), row('b', '2026-08-01', '2026-08-01T09:00:00.000Z')], isTruncated: true },
      { rows: [row('c')], isTruncated: false },
    ]
    const { result } = renderHook(() => useTransactionsPage(NO_FILTERS), {
      wrapper: wrapper(newClient()),
    })
    await waitFor(() => expect(result.current.loadedCount).toBe(2))

    result.current.fetchNextPage()
    await waitFor(() => expect(state.calls).toHaveLength(2))
    expect(state.calls[1]!.cursor).toEqual({
      occurredAt: '2026-08-01',
      createdAt: '2026-08-01T09:00:00.000Z',
      id: 'b',
    })
  })

  it('reports end-reached only when a page arrives without a sentinel', async () => {
    state.pages = [{ rows: [row('a')], isTruncated: false }]
    const { result } = renderHook(() => useTransactionsPage(NO_FILTERS), {
      wrapper: wrapper(newClient()),
    })
    await waitFor(() => expect(result.current.loadedCount).toBe(1))
    expect(result.current.hasNextPage).toBe(false)
    expect(result.current.endReached).toBe(true)
  })

  it('flattens pages in order and de-duplicates defensively by id', async () => {
    state.pages = [
      { rows: [row('a'), row('b')], isTruncated: true },
      { rows: [row('b'), row('c')], isTruncated: false },
    ]
    const { result } = renderHook(() => useTransactionsPage(NO_FILTERS), {
      wrapper: wrapper(newClient()),
    })
    await waitFor(() => expect(result.current.loadedCount).toBe(2))
    result.current.fetchNextPage()
    await waitFor(() => expect(result.current.pageCount).toBe(2))
    expect(result.current.rows.map((r) => r.id)).toEqual(['a', 'b', 'c'])
  })

  it('separates a FIRST-page failure from a next-page failure', async () => {
    state.pages = ['error']
    const { result } = renderHook(() => useTransactionsPage(NO_FILTERS), {
      wrapper: wrapper(newClient()),
    })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.isNextPageError).toBe(false)
    expect(result.current.rows).toEqual([])
  })

  it('keeps every loaded page when the NEXT page fails', async () => {
    state.pages = [{ rows: [row('a'), row('b')], isTruncated: true }, 'error']
    const { result } = renderHook(() => useTransactionsPage(NO_FILTERS), {
      wrapper: wrapper(newClient()),
    })
    await waitFor(() => expect(result.current.loadedCount).toBe(2))

    result.current.fetchNextPage()
    await waitFor(() => expect(result.current.isNextPageError).toBe(true))
    expect(result.current.isError).toBe(false)
    expect(result.current.rows.map((r) => r.id)).toEqual(['a', 'b'])
    expect(result.current.hasNextPage).toBe(true)
  })

  it('waits for a household', async () => {
    state.householdId = undefined
    const { result } = renderHook(() => useTransactionsPage(NO_FILTERS), {
      wrapper: wrapper(newClient()),
    })
    await waitFor(() => expect(result.current.isLoading).toBe(true))
    expect(state.calls).toHaveLength(0)
  })

  describe('the query key', () => {
    it('starts with the shared transactions prefix', () => {
      const key = transactionsPageQueryKey('hh-1', NO_FILTERS)
      expect(key[0]).toBe('transactions')
      expect(key).toContain('hh-1')
    })

    it('contains every filter', () => {
      const key = transactionsPageQueryKey('hh-1', {
        accountId: 'acc-1',
        categoryId: 'cat-1',
        withoutCategory: false,
        type: 'transfer',
        currency: 'EUR',
        search: 'kaufland',
        from: '2026-01-01',
        to: '2026-12-31',
      })
      for (const value of ['acc-1', 'cat-1', 'transfer', 'EUR', '2026-01-01', '2026-12-31']) {
        expect(key).toContain(value)
      }
    })

    /**
     * Gate 9b-e-g reversed this. The term used to be kept OUT of the key
     * because it ran in the browser and keying on it would have thrown away
     * loaded pages for nothing. It is applied by the database now, so those
     * pages answer a different question and discarding them is correct.
     */
    it('DOES contain the search term, so a new term is a new query', () => {
      const a = JSON.stringify(transactionsPageQueryKey('hh-1', NO_FILTERS))
      const b = JSON.stringify(
        transactionsPageQueryKey('hh-1', { ...NO_FILTERS, search: 'kaufland' }),
      )
      expect(a).not.toBe(b)
      expect(b).toContain('kaufland')
    })

    it('is identical for two states that mean "no search"', () => {
      // `structuralFiltersOf` normalises blank to null before this point; the
      // key must not distinguish a null from a null.
      const a = JSON.stringify(transactionsPageQueryKey('hh-1', NO_FILTERS))
      const b = JSON.stringify(transactionsPageQueryKey('hh-1', { ...NO_FILTERS, search: null }))
      expect(a).toBe(b)
    })

    it('differs when a structural filter differs', () => {
      const a = JSON.stringify(transactionsPageQueryKey('hh-1', NO_FILTERS))
      const b = JSON.stringify(transactionsPageQueryKey('hh-1', { ...NO_FILTERS, type: 'income' }))
      expect(a).not.toBe(b)
    })

    it('separates active and archived history', () => {
      const active = JSON.stringify(transactionsPageQueryKey('hh-1', NO_FILTERS, false))
      const archived = JSON.stringify(transactionsPageQueryKey('hh-1', NO_FILTERS, true))
      expect(active).not.toBe(archived)
      expect(archived).toContain('archived')
    })
  })

  it('uses the dedicated archived history read when requested', async () => {
    state.pages = [{ rows: [{ ...row('archived'), is_archived: true }], isTruncated: false }]
    const { result } = renderHook(() => useTransactionsPage(NO_FILTERS, true), {
      wrapper: wrapper(newClient()),
    })
    await waitFor(() => expect(result.current.loadedCount).toBe(1))
    expect(state.archivedCalls).toEqual([{ cursor: null }])
    expect(state.calls).toHaveLength(0)
  })

  it('starts at page 1 when a structural filter changes', async () => {
    state.pages = [
      { rows: [row('a'), row('b')], isTruncated: true },
      { rows: [row('c')], isTruncated: false },
      { rows: [row('income-1')], isTruncated: false },
    ]
    const client = newClient()
    const { rerender, result } = renderHook(
      ({ filters }: { filters: StructuralFilters }) => useTransactionsPage(filters),
      { wrapper: wrapper(client), initialProps: { filters: NO_FILTERS } },
    )
    await waitFor(() => expect(result.current.loadedCount).toBe(2))
    result.current.fetchNextPage()
    await waitFor(() => expect(result.current.pageCount).toBe(2))

    rerender({ filters: { ...NO_FILTERS, type: 'income' } })
    await waitFor(() => expect(result.current.pageCount).toBe(1))
    // The new query asked from the beginning, with the new filter.
    expect(state.calls.at(-1)!.cursor).toBeNull()
    expect(state.calls.at(-1)!.filters.type).toBe('income')
  })

  it('starts at page 1 when the SEARCH TERM changes', async () => {
    state.pages = [
      { rows: [row('a'), row('b')], isTruncated: true },
      { rows: [row('c')], isTruncated: false },
      { rows: [row('found-1')], isTruncated: false },
    ]
    const client = newClient()
    const { rerender, result } = renderHook(
      ({ filters }: { filters: StructuralFilters }) => useTransactionsPage(filters),
      { wrapper: wrapper(client), initialProps: { filters: NO_FILTERS } },
    )
    await waitFor(() => expect(result.current.loadedCount).toBe(2))
    result.current.fetchNextPage()
    await waitFor(() => expect(result.current.pageCount).toBe(2))

    rerender({ filters: { ...NO_FILTERS, search: 'kaufland' } })

    await waitFor(() => expect(result.current.pageCount).toBe(1))
    // Asked from the beginning, with the term, and nothing from before shown.
    expect(state.calls.at(-1)!.cursor).toBeNull()
    expect(state.calls.at(-1)!.filters.search).toBe('kaufland')
    expect(result.current.rows.map((r) => r.id)).toEqual(['found-1'])
  })

  it('shows no row from the previous term while the new one is loading', async () => {
    state.pages = [{ rows: [row('old-1'), row('old-2')], isTruncated: false }]
    const client = newClient()
    const { rerender, result } = renderHook(
      ({ filters }: { filters: StructuralFilters }) => useTransactionsPage(filters),
      { wrapper: wrapper(client), initialProps: { filters: NO_FILTERS } },
    )
    await waitFor(() => expect(result.current.loadedCount).toBe(2))

    // The next call never settles, so this is the in-flight state.
    state.pages = []
    rerender({ filters: { ...NO_FILTERS, search: 'kaufland' } })

    await waitFor(() => expect(result.current.rows).toEqual([]))
    expect(result.current.rows.map((r) => r.id)).not.toContain('old-1')
  })

  it('clearing the term returns to the unfiltered query', async () => {
    state.pages = [
      { rows: [row('a'), row('b')], isTruncated: false },
      { rows: [row('match')], isTruncated: false },
      { rows: [row('a'), row('b')], isTruncated: false },
    ]
    const client = newClient()
    const { rerender, result } = renderHook(
      ({ filters }: { filters: StructuralFilters }) => useTransactionsPage(filters),
      { wrapper: wrapper(client), initialProps: { filters: NO_FILTERS } },
    )
    await waitFor(() => expect(result.current.loadedCount).toBe(2))

    rerender({ filters: { ...NO_FILTERS, search: 'kaufland' } })
    await waitFor(() => expect(result.current.rows.map((r) => r.id)).toEqual(['match']))

    rerender({ filters: NO_FILTERS })
    await waitFor(() => expect(result.current.rows.map((r) => r.id)).toEqual(['a', 'b']))
    expect(state.calls.at(-1)!.filters.search).toBeNull()
  })

  it('does not restart when only the object identity of the filters changes', async () => {
    const client = newClient()
    const { rerender, result } = renderHook(
      ({ filters }: { filters: StructuralFilters }) => useTransactionsPage(filters),
      { wrapper: wrapper(client), initialProps: { filters: { ...NO_FILTERS } } },
    )
    await waitFor(() => expect(result.current.loadedCount).toBe(2))
    const before = state.calls.length

    // A fresh object with identical values — exactly what the container
    // produces on every keystroke in the text field.
    rerender({ filters: { ...NO_FILTERS } })
    await waitFor(() => expect(result.current.loadedCount).toBe(2))
    expect(state.calls.length).toBe(before)
  })

  describe('reset after a mutation', () => {
    it('an invalidation of the shared prefix RESETS to page 1', async () => {
      state.pages = [
        { rows: [row('a'), row('b')], isTruncated: true },
        { rows: [row('c')], isTruncated: false },
        { rows: [row('fresh')], isTruncated: false },
      ]
      const client = newClient()
      const { result } = renderHook(() => useTransactionsPage(NO_FILTERS), {
        wrapper: wrapper(client),
      })
      await waitFor(() => expect(result.current.loadedCount).toBe(2))
      result.current.fetchNextPage()
      await waitFor(() => expect(result.current.pageCount).toBe(2))

      // Exactly what `useInvalidateFinance()` does after any write.
      await client.invalidateQueries({ queryKey: ['transactions'] })

      // A plain invalidation would have refetched BOTH pages, the second with
      // its now-stale cursor. A reset goes back to one page, cursor null.
      await waitFor(() => expect(result.current.pageCount).toBe(1))
      expect(result.current.rows.map((r) => r.id)).toEqual(['fresh'])
      expect(state.calls.at(-1)!.cursor).toBeNull()
    })

    it('never refetches a page with a stale cursor', async () => {
      state.pages = [
        { rows: [row('a'), row('b', '2026-08-01', '2026-08-01T09:00:00.000Z')], isTruncated: true },
        { rows: [row('c')], isTruncated: false },
        { rows: [row('fresh')], isTruncated: false },
      ]
      const client = newClient()
      const { result } = renderHook(() => useTransactionsPage(NO_FILTERS), {
        wrapper: wrapper(client),
      })
      await waitFor(() => expect(result.current.loadedCount).toBe(2))
      result.current.fetchNextPage()
      await waitFor(() => expect(result.current.pageCount).toBe(2))
      const cursorsBefore = state.calls.filter((c) => c.cursor !== null).length

      await client.invalidateQueries({ queryKey: ['transactions'] })
      await waitFor(() => expect(result.current.pageCount).toBe(1))

      // No NEW cursored call was made by the reset itself.
      expect(state.calls.filter((c) => c.cursor !== null).length).toBe(cursorsBefore)
    })

    it('resets ONLY its own key, never an unrelated query', async () => {
      // `gcTime` is deliberately not zero here: an observer-less entry set by
      // hand would otherwise be collected immediately and the assertion would
      // pass for the wrong reason.
      const client = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: Infinity } },
      })
      const reset = vi.spyOn(client, 'resetQueries')
      const { result } = renderHook(() => useTransactionsPage(NO_FILTERS), {
        wrapper: wrapper(client),
      })
      await waitFor(() => expect(result.current.loadedCount).toBe(2))

      client.setQueryData(['accounts', 'hh-1'], ['untouched'])
      await client.invalidateQueries({ queryKey: ['transactions'] })
      await waitFor(() => expect(result.current.pageCount).toBe(1))

      expect(client.getQueryData(['accounts', 'hh-1'])).toEqual(['untouched'])
      // Every reset it performed was exact, and for its own key only.
      expect(reset).toHaveBeenCalled()
      for (const call of reset.mock.calls) {
        expect(call[0]).toMatchObject({ exact: true })
        expect((call[0] as { queryKey: unknown[] }).queryKey[0]).toBe('transactions')
      }
    })
  })
})
