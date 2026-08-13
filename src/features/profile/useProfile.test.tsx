import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import type { ProfileRow, ProfileUpdate } from '@/lib/supabase/database.types'

/**
 * Premium 1.0 Gate 2 — `useProfile()`/`useUpdateProfile()` contract: query
 * key, auth-gated `enabled`, loading/success/error, mutation payload, cache
 * behavior on success/failure, cache sharing across consumers, and the
 * integration point with `useProfileToday()` (does NOT repeat Gate 1d's
 * exhaustive fallback-chain coverage — see useProfileToday.test.ts for that).
 */

const mockUser = vi.hoisted(() => ({ current: { id: 'user-1', email: 'a@example.test' } as { id: string; email: string } | null }))
vi.mock('@/features/auth/AuthProvider', () => ({
  useAuth: () => ({ user: mockUser.current }),
}))

const mockEnsureProfile = vi.fn<(userId: string) => Promise<ProfileRow>>()
const mockUpdateProfile = vi.fn<(userId: string, patch: ProfileUpdate) => Promise<ProfileRow>>()
vi.mock('./profileService', () => ({
  ensureProfile: (userId: string) => mockEnsureProfile(userId),
  updateProfile: (userId: string, patch: ProfileUpdate) => mockUpdateProfile(userId, patch),
}))

// Same self-contained reimplementation pattern as useProfileToday.test.ts /
// useSafeToSpend.test.tsx — `todayISO`'s internal call to `detectTimeZone` is
// a same-module reference `importOriginal`+spread can't intercept, so the
// mock provides both directly, routed through `mockDetectTimeZone` so tests
// never depend on the CI machine's real timezone.
const mockDetectTimeZone = vi.fn(() => 'UTC')
vi.mock('@/lib/regions/timezones', () => ({
  detectTimeZone: () => mockDetectTimeZone(),
  todayISO: (timeZone?: string, now: Date = new Date()) => {
    const format = (zone: string) => {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now)
      const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
      return `${get('year')}-${get('month')}-${get('day')}`
    }
    const zone = timeZone && timeZone.trim() ? timeZone : mockDetectTimeZone()
    try {
      return format(zone)
    } catch {
      return format(mockDetectTimeZone())
    }
  },
}))

const { useProfile, useUpdateProfile, profileQueryKey } = await import('./useProfile')
const { useProfileToday } = await import('./useProfileToday')

function row(overrides: Partial<ProfileRow> = {}): ProfileRow {
  return {
    id: 'user-1',
    display_name: null,
    country_code: null,
    fiscal_residence_country_code: null,
    locale: null,
    base_currency: null,
    timezone: null,
    simple_mode: false,
    onboarding_completed: false,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function wrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  }
}
function makeQueryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}

beforeEach(() => {
  mockUser.current = { id: 'user-1', email: 'a@example.test' }
  mockEnsureProfile.mockReset()
  mockUpdateProfile.mockReset()
  mockDetectTimeZone.mockReset().mockReturnValue('UTC')
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('useProfile — query key and auth gating', () => {
  it('keys the query by exactly ["profile", userId]', async () => {
    mockEnsureProfile.mockResolvedValue(row())
    const qc = makeQueryClient()
    renderHook(() => useProfile(), { wrapper: wrapper(qc) })
    await waitFor(() => expect(qc.getQueryData(['profile', 'user-1'])).toBeDefined())
    expect(profileQueryKey('user-1')).toEqual(['profile', 'user-1'])
  })

  it('stays disabled and never calls ensureProfile while signed out', () => {
    mockUser.current = null
    const qc = makeQueryClient()
    const { result } = renderHook(() => useProfile(), { wrapper: wrapper(qc) })
    expect(result.current.fetchStatus).toBe('idle')
    expect(mockEnsureProfile).not.toHaveBeenCalled()
  })
})

describe('useProfile — loading/success/error', () => {
  it('reports loading, then success with the resolved row', async () => {
    let resolve!: (r: ProfileRow) => void
    mockEnsureProfile.mockReturnValue(new Promise((r) => { resolve = r }))
    const qc = makeQueryClient()
    const { result } = renderHook(() => useProfile(), { wrapper: wrapper(qc) })
    expect(result.current.isLoading).toBe(true)

    resolve(row({ display_name: 'Ana' }))
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(result.current.data?.display_name).toBe('Ana')
  })

  it('surfaces a service-layer error without inventing a fallback profile', async () => {
    mockEnsureProfile.mockRejectedValue(new Error('rls denied'))
    const qc = makeQueryClient()
    const { result } = renderHook(() => useProfile(), { wrapper: wrapper(qc) })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(result.current.data).toBeUndefined()
  })
})

describe('useProfile — cache sharing between consumers (staleTime)', () => {
  it('a second consumer on the same QueryClient reuses the cached row instantly — no second ensureProfile call', async () => {
    mockEnsureProfile.mockResolvedValue(row({ display_name: 'Cached' }))
    const qc = makeQueryClient()
    const first = renderHook(() => useProfile(), { wrapper: wrapper(qc) })
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true))
    expect(mockEnsureProfile).toHaveBeenCalledTimes(1)

    const second = renderHook(() => useProfile(), { wrapper: wrapper(qc) })
    expect(second.result.current.data?.display_name).toBe('Cached')
    expect(second.result.current.isLoading).toBe(false)
    expect(mockEnsureProfile).toHaveBeenCalledTimes(1)
  })
})

describe('useUpdateProfile — mutation payload contract', () => {
  it('calls updateProfile with the caller\'s own id and exactly the given patch', async () => {
    mockUpdateProfile.mockResolvedValue(row({ display_name: 'Ana' }))
    const qc = makeQueryClient()
    const { result } = renderHook(() => useUpdateProfile(), { wrapper: wrapper(qc) })
    result.current.mutate({ display_name: 'Ana' })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    expect(mockUpdateProfile).toHaveBeenCalledWith('user-1', { display_name: 'Ana' })
  })

  it('a signed-out invocation fails safely rather than silently updating nobody\'s profile', async () => {
    mockUser.current = null
    const qc = makeQueryClient()
    const { result } = renderHook(() => useUpdateProfile(), { wrapper: wrapper(qc) })
    result.current.mutate({ display_name: 'X' })
    await waitFor(() => expect(result.current.isError).toBe(true))
    expect(mockUpdateProfile).not.toHaveBeenCalled()
  })
})

describe('useUpdateProfile — cache effects on success/failure', () => {
  it('on success, writes the updated row straight into the profile cache (setQueryData — never a second network read)', async () => {
    mockUpdateProfile.mockResolvedValue(row({ timezone: 'Europe/Chisinau' }))
    const qc = makeQueryClient()
    const { result } = renderHook(() => useUpdateProfile(), { wrapper: wrapper(qc) })
    result.current.mutate({ timezone: 'Europe/Chisinau' })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(qc.getQueryData(profileQueryKey('user-1'))).toEqual(row({ timezone: 'Europe/Chisinau' }))
    expect(mockEnsureProfile).not.toHaveBeenCalled()
  })

  it('on failure, leaves any previously cached profile untouched', async () => {
    const qc = makeQueryClient()
    qc.setQueryData(profileQueryKey('user-1'), row({ display_name: 'Before' }))
    mockUpdateProfile.mockRejectedValue(new Error('network down'))
    const { result } = renderHook(() => useUpdateProfile(), { wrapper: wrapper(qc) })
    result.current.mutate({ display_name: 'After' })
    await waitFor(() => expect(result.current.isError).toBe(true))

    expect(qc.getQueryData(profileQueryKey('user-1'))).toEqual(row({ display_name: 'Before' }))
  })

  it('a second useProfile() consumer observes the mutation\'s cache write without its own refetch', async () => {
    mockEnsureProfile.mockResolvedValue(row({ display_name: 'Original' }))
    mockUpdateProfile.mockResolvedValue(row({ display_name: 'Renamed' }))
    const qc = makeQueryClient()
    const reader = renderHook(() => useProfile(), { wrapper: wrapper(qc) })
    await waitFor(() => expect(reader.result.current.data?.display_name).toBe('Original'))

    const writer = renderHook(() => useUpdateProfile(), { wrapper: wrapper(qc) })
    writer.result.current.mutate({ display_name: 'Renamed' })
    await waitFor(() => expect(writer.result.current.isSuccess).toBe(true))

    expect(reader.result.current.data?.display_name).toBe('Renamed')
    expect(mockEnsureProfile).toHaveBeenCalledTimes(1)
  })
})

describe('useUpdateProfile — Simple Mode (existing infrastructure only, no navigation change)', () => {
  it('useProfile() reads simple_mode: true', async () => {
    mockEnsureProfile.mockResolvedValue(row({ simple_mode: true }))
    const qc = makeQueryClient()
    const { result } = renderHook(() => useProfile(), { wrapper: wrapper(qc) })
    await waitFor(() => expect(result.current.data?.simple_mode).toBe(true))
  })

  it('persists simple_mode: false explicitly — a falsy boolean is sent and cached, not dropped', async () => {
    mockUpdateProfile.mockResolvedValue(row({ simple_mode: false }))
    const qc = makeQueryClient()
    const { result } = renderHook(() => useUpdateProfile(), { wrapper: wrapper(qc) })
    result.current.mutate({ simple_mode: false })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))

    expect(mockUpdateProfile).toHaveBeenCalledWith('user-1', { simple_mode: false })
    expect(qc.getQueryData<ProfileRow>(profileQueryKey('user-1'))?.simple_mode).toBe(false)
  })
})

describe('useProfile — integration with useProfileToday() (Gate 2 §G, not repeating Gate 1d\'s fallback-chain tests)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date('2026-06-15T11:00:00.000Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('after a successful profiles.timezone update, useProfileToday() (sharing the same QueryClient) reflects the new household day — no manual invalidate needed, the query-cache write alone drives the rerender', async () => {
    mockEnsureProfile.mockResolvedValue(row({ timezone: 'UTC' }))
    mockUpdateProfile.mockResolvedValue(row({ timezone: 'Pacific/Kiritimati' }))
    const qc = makeQueryClient()

    const profileHook = renderHook(() => useProfile(), { wrapper: wrapper(qc) })
    await waitFor(() => expect(profileHook.result.current.isSuccess).toBe(true))

    const todayHook = renderHook(() => useProfileToday(), { wrapper: wrapper(qc) })
    // 11:00 UTC on 2026-06-15 is still June 15 in UTC.
    expect(todayHook.result.current).toBe('2026-06-15')

    const updateHook = renderHook(() => useUpdateProfile(), { wrapper: wrapper(qc) })
    updateHook.result.current.mutate({ timezone: 'Pacific/Kiritimati' })
    await waitFor(() => expect(updateHook.result.current.isSuccess).toBe(true))

    // Same instant, but Pacific/Kiritimati (UTC+14) is already June 16 —
    // useProfileToday's own useProfile() subscription re-renders it
    // automatically once the mutation writes the new row into the cache.
    await waitFor(() => expect(todayHook.result.current).toBe('2026-06-16'))
  })
})
