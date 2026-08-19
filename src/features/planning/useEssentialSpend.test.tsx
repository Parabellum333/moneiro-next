import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import type { EssentialWindow } from './domain/essentialWindow'

/**
 * Premium 1.0 Gate 9b-e-d-b — the essential-spend hook.
 *
 * The properties here are the ones neither the SQL tests nor the service tests
 * can reach: that the query waits for the real profile before deriving a
 * window, that the window is the three-calendar-month one and not a 90-day
 * approximation, that the key sits under the `transactions` prefix so every
 * existing finance invalidation refreshes it, and that a failed refetch keeps
 * the last valid figures instead of blanking them.
 */

const state = vi.hoisted(() => ({
  householdId: 'hh-1' as string | undefined,
  profileSuccess: true,
  today: '2026-08-19',
  calls: [] as { householdId: string; window: EssentialWindow }[],
  /** Result per call index; 'error' makes exactly that call fail. */
  results: [] as ('error' | Record<string, unknown>)[],
}))

vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => ({ data: state.householdId }),
}))

vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => ({ isSuccess: state.profileSuccess }),
}))

vi.mock('@/features/profile/useProfileToday', () => ({
  useProfileToday: () => state.today,
}))

vi.mock('./essentialSpendService', () => ({
  summarizeEssentialSpend: (householdId: string, window: EssentialWindow) => {
    const index = state.calls.length
    state.calls.push({ householdId, window })
    const result = state.results[index]
    if (result === 'error' || result === undefined) {
      return Promise.reject(new Error('summary failed'))
    }
    return Promise.resolve(result)
  },
}))

const { useEssentialSpend } = await import('./useEssentialSpend')

const summary = (over: Record<string, unknown> = {}) => ({
  baseCurrency: 'RON',
  clearedTotal: '3600.0000',
  pendingTotal: '0.0000',
  clearedCount: 42,
  pendingCount: 0,
  unconvertedCount: 0,
  since: '2026-05-20',
  until: '2026-08-19',
  ...over,
})

function wrapper(client: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  )
}

function newClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  })
}

describe('useEssentialSpend', () => {
  beforeEach(() => {
    state.householdId = 'hh-1'
    state.profileSuccess = true
    state.today = '2026-08-19'
    state.calls = []
    state.results = [summary()]
  })

  it('asks for the three-calendar-month window ending on the profile day', async () => {
    const { result } = renderHook(() => useEssentialSpend(), { wrapper: wrapper(newClient()) })
    await waitFor(() => expect(result.current.data).not.toBeNull())
    expect(state.calls[0]!.window).toEqual({
      since: '2026-05-20', until: '2026-08-19', months: 3,
    })
  })

  it('does not use a 90-day approximation', async () => {
    // `today - 3 * 30 days` from 2026-08-19 is 2026-05-21, one day off. The
    // divisor was 3 either way, so that day was silently unaccounted for.
    const { result } = renderHook(() => useEssentialSpend(), { wrapper: wrapper(newClient()) })
    await waitFor(() => expect(result.current.data).not.toBeNull())
    expect(state.calls[0]!.window.since).not.toBe('2026-05-21')
  })

  it('waits for the real profile before querying anything', async () => {
    state.profileSuccess = false
    const { result } = renderHook(() => useEssentialSpend(), { wrapper: wrapper(newClient()) })
    await waitFor(() => expect(result.current.isLoading).toBe(true))
    expect(state.calls).toHaveLength(0)
  })

  it('waits for the household too', async () => {
    state.householdId = undefined
    const { result } = renderHook(() => useEssentialSpend(), { wrapper: wrapper(newClient()) })
    await waitFor(() => expect(result.current.isLoading).toBe(true))
    expect(state.calls).toHaveLength(0)
  })

  it('reports loading, not error and not data, while gated', () => {
    state.profileSuccess = false
    const { result } = renderHook(() => useEssentialSpend(), { wrapper: wrapper(newClient()) })
    expect(result.current.isLoading).toBe(true)
    expect(result.current.isError).toBe(false)
    expect(result.current.data).toBeNull()
  })

  it('exposes the window even before the data arrives, so the UI can name it', () => {
    state.profileSuccess = false
    const { result } = renderHook(() => useEssentialSpend(), { wrapper: wrapper(newClient()) })
    expect(result.current.window.until).toBe('2026-08-19')
  })

  it('surfaces a first-load failure as isError with no data', async () => {
    state.results = ['error']
    const { result } = renderHook(() => useEssentialSpend(), { wrapper: wrapper(newClient()) })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.data).toBeNull()
    expect(result.current.isStaleError).toBe(false)
    expect(result.current.isLoading).toBe(false)
  })

  it('keeps the last valid summary when a REFETCH fails', async () => {
    state.results = [summary(), 'error']
    const client = newClient()
    const { result } = renderHook(() => useEssentialSpend(), { wrapper: wrapper(client) })
    await waitFor(() => expect(result.current.data).not.toBeNull())

    result.current.refetch()
    await waitFor(() => expect(result.current.isStaleError).toBe(true))
    expect(result.current.data?.clearedTotal).toBe('3600.0000')
    expect(result.current.isError).toBe(false)
  })

  it('sits under the `transactions` prefix, so every finance write refreshes it', async () => {
    const client = newClient()
    const { result } = renderHook(() => useEssentialSpend(), { wrapper: wrapper(client) })
    await waitFor(() => expect(result.current.data).not.toBeNull())

    const key = client.getQueryCache().getAll()[0]!.queryKey
    expect(key[0]).toBe('transactions')
    expect(key).toContain('hh-1')
  })

  it('is actually refetched by an invalidation of the shared prefix', async () => {
    state.results = [summary(), summary({ clearedTotal: '9000.0000' })]
    const client = newClient()
    const { result } = renderHook(() => useEssentialSpend(), { wrapper: wrapper(client) })
    await waitFor(() => expect(result.current.data).not.toBeNull())

    await client.invalidateQueries({ queryKey: ['transactions'] })
    await waitFor(() => expect(result.current.data?.clearedTotal).toBe('9000.0000'))
  })

  it('keys the window into the cache, so a day rollover is a new entry', async () => {
    state.results = [summary(), summary({ clearedTotal: '4200.0000', until: '2026-08-20' })]
    const client = newClient()
    const { rerender, result } = renderHook(() => useEssentialSpend(), { wrapper: wrapper(client) })
    await waitFor(() => expect(result.current.data).not.toBeNull())

    state.today = '2026-08-20'
    rerender()
    await waitFor(() => expect(state.calls).toHaveLength(2))
    expect(state.calls[1]!.window.until).toBe('2026-08-20')
  })

  it('shows the previous window while the new one loads, rather than blanking', async () => {
    state.results = [summary(), summary({ clearedTotal: '4200.0000' })]
    const client = newClient()
    const { rerender, result } = renderHook(() => useEssentialSpend(), { wrapper: wrapper(client) })
    await waitFor(() => expect(result.current.data).not.toBeNull())

    state.today = '2026-08-20'
    rerender()
    // The instant after the key changes there is still a summary on screen.
    expect(result.current.data).not.toBeNull()
    expect(result.current.isLoading).toBe(false)
  })

  it('passes the household id through unchanged', async () => {
    state.householdId = 'hh-other'
    const { result } = renderHook(() => useEssentialSpend(), { wrapper: wrapper(newClient()) })
    await waitFor(() => expect(result.current.data).not.toBeNull())
    expect(state.calls[0]!.householdId).toBe('hh-other')
  })
})
