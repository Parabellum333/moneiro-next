import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'

// Captures every call `useSafeToSpend` makes into `useEnsureHorizon`, so the
// "same today used consistently by every input" contract (Premium 1.0 Gate
// 1) is provable at the integration level, not just by code inspection.
const ensureHorizonCalls = vi.hoisted(() => [] as Array<[number, string, boolean]>)
const queryMocks = vi.hoisted(() => ({
  readRefetch: vi.fn(),
  horizonRefetch: vi.fn(),
  activeRules: false,
}))

// `todayISO`'s own internal fallback call to `detectTimeZone` is a
// same-module reference that `importOriginal()` + spread cannot intercept
// (it would keep resolving to the real `detectTimeZone`, not this mock) —
// so this provides a self-contained reimplementation that explicitly routes
// through `mockDetectTimeZone`, mirroring the real fallback chain exactly.
const mockDetectTimeZone = vi.fn(() => 'UTC')
vi.mock('@/lib/regions/timezones', () => ({
  detectTimeZone: () => mockDetectTimeZone(),
  todayISO: (timeZone?: string, now: Date = new Date()) => {
    const format = (zone: string) =>
      new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      })
        .formatToParts(now)
        .reduce(
          (acc, p) =>
            p.type === 'year' || p.type === 'month' || p.type === 'day'
              ? { ...acc, [p.type]: p.value }
              : acc,
          {} as Record<string, string>,
        )
    const zone = timeZone && timeZone.trim() ? timeZone : mockDetectTimeZone()
    let parts: Record<string, string>
    try {
      parts = format(zone)
    } catch {
      parts = format(mockDetectTimeZone())
    }
    return `${parts.year}-${parts.month}-${parts.day}`
  },
}))

const mockUseProfile = vi.fn()
vi.mock('@/features/profile/useProfile', () => ({
  useProfile: () => mockUseProfile(),
}))

vi.mock('@/features/finance/useFinance', () => ({
  useHousehold: () => ({ data: 'household-1', refetch: queryMocks.readRefetch }),
  useAccounts: () => ({ data: [], isLoading: false, refetch: queryMocks.readRefetch }),
}))

vi.mock('./budgetService', () => ({
  budgetReservesInRange: vi.fn(async () => []),
}))

vi.mock('./usePlanning', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./usePlanning')>()
  return {
    ...actual,
    useRecurringRules: () => ({
      data: queryMocks.activeRules
        ? [{ id: 'rule-1', status: 'active', kind: 'expense' }]
        : [],
      isLoading: false,
      refetch: queryMocks.readRefetch,
    }),
    useOccurrences: () => ({ data: [], isLoading: false, refetch: queryMocks.readRefetch }),
    useDebts: () => ({ data: [], isLoading: false, refetch: queryMocks.readRefetch }),
    useAccountReserved: () => ({ data: [], isLoading: false, refetch: queryMocks.readRefetch }),
    useEnsureHorizon: (days: number, today: string, enabled: boolean) => {
      ensureHorizonCalls.push([days, today, enabled])
      return {
        data: undefined,
        isError: false,
        refetch: queryMocks.horizonRefetch,
      }
    },
  }
})

const { useSafeToSpend } = await import('./useSafeToSpend')
const { todayISO } = await import('@/lib/regions/timezones')

function wrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    )
  }
}

function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}

beforeEach(() => {
  ensureHorizonCalls.length = 0
  mockUseProfile.mockReset().mockReturnValue({
    data: { timezone: 'Pacific/Kiritimati', base_currency: 'RON' },
    isLoading: false,
    refetch: queryMocks.readRefetch,
  })
  queryMocks.readRefetch.mockReset()
  queryMocks.horizonRefetch.mockReset()
  queryMocks.activeRules = false
  mockDetectTimeZone.mockReset().mockReturnValue('UTC')
  vi.useFakeTimers()
  // 11:00 UTC on 2026-06-15 — still June 15 in UTC, already June 16 in
  // Pacific/Kiritimati (UTC+14) and still June 14 with the UTC fallback.
  vi.setSystemTime(new Date('2026-06-15T11:00:00.000Z'))
})

afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})

describe('useSafeToSpend — timezone-aware "today", threaded consistently', () => {
  // `today` is computed synchronously (no query/async dependency), so it is
  // already correct on the hook's very first render — no `waitFor` needed,
  // which also avoids fighting the fake timers pinning `Date` above.

  it('derives "today" from profiles.timezone and reports the household-zone calendar day, not the UTC day', () => {
    const qc = makeQueryClient()
    const { result } = renderHook(() => useSafeToSpend(), { wrapper: wrapper(qc) })

    expect(result.current.today).toBe('2026-06-16')
    expect(result.current.today).toBe(todayISO('Pacific/Kiritimati'))
    expect(result.current.today).not.toBe(todayISO('UTC'))
  })

  it('passes the exact same "today" to useEnsureHorizon as the one used for the horizon/bills/reserve-range calculation — never a second, independent computation', () => {
    const qc = makeQueryClient()
    const { result } = renderHook(() => useSafeToSpend(), { wrapper: wrapper(qc) })

    expect(result.current.today).toBe('2026-06-16')
    expect(ensureHorizonCalls).toHaveLength(1)
    const [days, today, enabled] = ensureHorizonCalls[0]!
    expect(days).toBe(62)
    expect(today).toBe(result.current.today)
    expect(today).toBe('2026-06-16')
    expect(enabled).toBe(true)
  })

  it('keeps occurrence generation disabled for a read-only consumer', () => {
    queryMocks.activeRules = true
    const qc = makeQueryClient()
    const { result } = renderHook(
      () => useSafeToSpend({ generateOccurrences: false }),
      { wrapper: wrapper(qc) },
    )

    expect(ensureHorizonCalls).toEqual([[62, result.current.today, false]])
    expect(result.current.occurrenceHorizonReady).toBe(false)
    expect(result.current.occurrenceHorizonError).toBe(false)
    result.current.retry?.()
    expect(queryMocks.readRefetch).toHaveBeenCalled()
    expect(queryMocks.horizonRefetch).not.toHaveBeenCalled()
  })

  it('falls back to the browser-detected zone (never a silent UTC guess) while the profile is still loading', () => {
    mockUseProfile.mockReturnValue({ data: undefined, isLoading: true })
    mockDetectTimeZone.mockReturnValue('America/New_York')
    const qc = makeQueryClient()
    const { result } = renderHook(() => useSafeToSpend(), { wrapper: wrapper(qc) })

    // 11:00 UTC on 2026-06-15 is 07:00 EDT — still June 15 in America/New_York.
    expect(result.current.today).toBe('2026-06-15')
    expect(mockDetectTimeZone).toHaveBeenCalled()
  })

  it('falls back to the browser-detected zone when the stored profile timezone is null (legacy/edge-case data)', () => {
    mockUseProfile.mockReturnValue({
      data: { timezone: null, base_currency: 'RON' },
      isLoading: false,
    })
    mockDetectTimeZone.mockReturnValue('America/New_York')
    const qc = makeQueryClient()
    const { result } = renderHook(() => useSafeToSpend(), { wrapper: wrapper(qc) })

    expect(result.current.today).toBe('2026-06-15')
  })
})
